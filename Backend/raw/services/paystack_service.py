import hashlib
import hmac
import json
import secrets
from datetime import datetime, timezone

import requests
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from .. import models
from ..config import settings
from .notification_service import add_notification


PAYSTACK_API = "https://api.paystack.co"


def _secret_key() -> str:
    if not settings.paystack_secret_key:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Paystack is not configured")
    return settings.paystack_secret_key


def _request(method: str, path: str, **kwargs) -> dict:
    try:
        response = requests.request(
            method,
            f"{PAYSTACK_API}{path}",
            headers={"Authorization": f"Bearer {_secret_key()}", "Content-Type": "application/json"},
            timeout=15,
            **kwargs,
        )
        payload = response.json()
    except (requests.RequestException, ValueError) as error:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Could not reach Paystack") from error
    if not response.ok or not payload.get("status"):
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=payload.get("message", "Paystack request failed"))
    return payload["data"]


def make_reference(payment_id: int) -> str:
    return f"ride-split-{payment_id}-{secrets.token_urlsafe(12).replace('_', '-')}"


def initialize_payment(payment: models.Payment, user: models.User, db: Session) -> dict:
    if payment.status == models.PaymentStatus.succeeded:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This payment has already succeeded")

    reference = make_reference(payment.id)
    body = {
        "email": user.email,
        "amount": str(payment.amount_pesewas),
        "currency": payment.currency,
        "reference": reference,
        "metadata": json.dumps({"payment_id": payment.id, "participant_id": payment.participant_id}),
    }
    if settings.paystack_callback_url:
        body["callback_url"] = settings.paystack_callback_url

    data = _request("POST", "/transaction/initialize", json=body)
    payment.provider = "PAYSTACK"
    payment.status = models.PaymentStatus.processing
    attempt = models.PaymentAttempt(
        payment_id=payment.id,
        provider="PAYSTACK",
        provider_attempt_id=data["reference"],
        status="INITIALIZED",
    )
    db.add(attempt)
    db.commit()
    return {
        "payment_id": payment.id,
        "authorization_url": data["authorization_url"],
        "access_code": data.get("access_code"),
        "reference": data["reference"],
    }


def verify_payment(reference: str, payment: models.Payment, db: Session) -> models.Payment:
    data = _request("GET", f"/transaction/verify/{reference}")
    expected_currency = payment.currency.upper()
    if data.get("amount") != payment.amount_pesewas or data.get("currency", "").upper() != expected_currency:
        payment.status = models.PaymentStatus.failed
        payment.failure_reason = "Paystack amount or currency did not match the payment obligation"
        db.commit()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=payment.failure_reason)

    attempt = (
        db.query(models.PaymentAttempt)
        .filter(models.PaymentAttempt.payment_id == payment.id, models.PaymentAttempt.provider_attempt_id == reference)
        .order_by(models.PaymentAttempt.id.desc())
        .first()
    )
    if data.get("status") == "success":
        was_succeeded = payment.status == models.PaymentStatus.succeeded
        payment.status = models.PaymentStatus.succeeded
        payment.provider = "PAYSTACK"
        payment.provider_payment_id = str(data["id"])
        payment.failure_reason = None
        payment.paid_at = datetime.now(timezone.utc)
        if not was_succeeded:
            add_notification(
                db,
                payment.participant.user_id,
                models.NotificationType.payment_update,
                "Payment successful",
                f"Your payment for ride #{payment.participant.ride_id} was received.",
                payment.participant.ride_id,
            )
        if attempt:
            attempt.status = "SUCCEEDED"
            attempt.completed_at = datetime.now(timezone.utc)
    else:
        payment.status = models.PaymentStatus.failed
        payment.failure_reason = data.get("gateway_response") or data.get("status") or "Paystack payment was not successful"
        if attempt:
            attempt.status = "FAILED"
            attempt.failure_reason = payment.failure_reason
            attempt.completed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(payment)
    return payment


def valid_webhook_signature(raw_body: bytes, signature: str | None) -> bool:
    webhook_secret = settings.paystack_webhook_secret or settings.paystack_secret_key
    return bool(signature and webhook_secret and hmac.compare_digest(
        hmac.new(webhook_secret.encode(), raw_body, hashlib.sha512).hexdigest(), signature,
    ))
