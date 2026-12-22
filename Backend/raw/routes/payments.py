import json

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from .. import models, oauth, schemas
from ..database import get_db
from ..services import paystack_service


router = APIRouter(tags=["Payments"], prefix="/payments")


def get_owned_payment(payment_id: int, current_user: models.User, db: Session) -> models.Payment:
    payment = (
        db.query(models.Payment)
        .join(models.RideParticipant)
        .filter(models.Payment.id == payment_id, models.RideParticipant.user_id == current_user.id)
        .first()
    )
    if not payment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment not found")
    return payment


@router.get("/me", response_model=list[schemas.PaymentOut])
def list_my_payments(
    ride_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(oauth.get_current_user),
):
    query = (
        db.query(models.Payment)
        .join(models.RideParticipant)
        .filter(models.RideParticipant.user_id == current_user.id)
    )
    if ride_id is not None:
        query = query.filter(models.RideParticipant.ride_id == ride_id)
    return query.order_by(models.Payment.created_at.desc()).all()


@router.post("/{payment_id}/initialize", response_model=schemas.PaymentInitializeOut)
def initialize_payment(
    payment_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(oauth.get_current_user),
):
    payment = get_owned_payment(payment_id, current_user, db)
    return paystack_service.initialize_payment(payment, current_user, db)


@router.post("/verify/{reference}", response_model=schemas.PaymentOut)
def verify_payment(
    reference: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(oauth.get_current_user),
):
    payment = (
        db.query(models.Payment)
        .join(models.PaymentAttempt)
        .join(models.RideParticipant)
        .filter(
            models.PaymentAttempt.provider_attempt_id == reference,
            models.RideParticipant.user_id == current_user.id,
        )
        .first()
    )
    if not payment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment reference not found")
    return paystack_service.verify_payment(reference, payment, db)


@router.get("/callback")
def payment_callback(
    reference: str | None = None,
    trxref: str | None = None,
    db: Session = Depends(get_db),
):
    reference = reference or trxref
    if not reference:
        return RedirectResponse(paystack_service.settings.frontend_url)
    payment = (
        db.query(models.Payment)
        .join(models.PaymentAttempt)
        .join(models.RideParticipant)
        .filter(models.PaymentAttempt.provider_attempt_id == reference)
        .first()
    )
    if not payment:
        return RedirectResponse(f"{paystack_service.settings.frontend_url}/?payment_reference={reference}")
    return RedirectResponse(
        f"{paystack_service.settings.frontend_url}/rides/{payment.participant.ride_id}?payment_reference={reference}"
    )


@router.post("/webhook", include_in_schema=False)
async def paystack_webhook(
    request: Request,
    x_paystack_signature: str | None = Header(default=None),
    db: Session = Depends(get_db),
):
    raw_body = await request.body()
    if not paystack_service.valid_webhook_signature(raw_body, x_paystack_signature):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid webhook signature")
    try:
        payload = json.loads(raw_body)
        event_type = payload["event"]
        data = payload["data"]
        reference = data.get("reference")
    except (KeyError, TypeError, ValueError) as error:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid webhook payload") from error
    event_id = f"PAYSTACK:{data.get('id', reference)}:{event_type}"
    existing_event = db.query(models.PaymentWebhookEvent).filter_by(provider_event_id=event_id).first()
    if existing_event:
        return {"received": True}
    event = models.PaymentWebhookEvent(
        provider="PAYSTACK",
        provider_event_id=event_id,
        event_type=event_type,
        payload=raw_body.decode("utf-8"),
        processing_status="RECEIVED",
    )
    db.add(event)
    db.flush()
    if event_type == "charge.success" and reference:
        payment = (
            db.query(models.Payment)
            .join(models.PaymentAttempt)
            .filter(models.PaymentAttempt.provider_attempt_id == reference)
            .first()
        )
        if payment:
            paystack_service.verify_payment(reference, payment, db)
    event.processing_status = "PROCESSED"
    db.commit()
    return {"received": True}
