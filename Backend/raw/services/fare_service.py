from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from .. import models, schemas
from .notification_service import add_notification


def ensure_fare_is_immutable(existing_fare: int | None, existing_currency: str, payload: schemas.RideFareFinalize) -> None:
    if existing_fare != payload.final_fare_pesewas or existing_currency != payload.currency:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This ride's fare obligations are immutable")


def split_equal_fare(total_pesewas: int, participant_ids: list[int]) -> dict[int, int]:
    """Split integer pesewas deterministically by ascending participant id."""
    if total_pesewas < 0:
        raise ValueError("Fare cannot be negative")
    if not participant_ids:
        raise ValueError("A fare needs at least one participant")
    ordered_ids = sorted(participant_ids)
    base, remainder = divmod(total_pesewas, len(ordered_ids))
    return {
        participant_id: base + (1 if index < remainder else 0)
        for index, participant_id in enumerate(ordered_ids)
    }


def finalize_fare(
    ride_id: int,
    payload: schemas.RideFareFinalize,
    current_user: models.User,
    db: Session,
):
    if not current_user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your account is not active")
    ride = db.query(models.Ride).filter(models.Ride.id == ride_id).with_for_update().first()
    if not ride:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ride not found")
    if ride.driver_id != current_user.id and current_user.role != models.Role.admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the assigned driver or an administrator can finalize the fare")
    if ride.status != models.RideStatus.completed:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Fare can only be finalized after the ride is completed")
    currency = payload.currency.strip().upper()
    if len(currency) != 3:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Currency must be a three-letter code")

    existing_obligations = (
        db.query(models.Payment)
        .join(models.RideParticipant)
        .filter(models.RideParticipant.ride_id == ride.id)
        .all()
    )
    if existing_obligations:
        ensure_fare_is_immutable(
            ride.final_fare_pesewas,
            ride.currency,
            payload.model_copy(update={"currency": currency}),
        )
        return ride

    participants = (
        db.query(models.RideParticipant)
        .filter(models.RideParticipant.ride_id == ride.id)
        .order_by(models.RideParticipant.id.asc())
        .with_for_update()
        .all()
    )
    if not participants:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cannot finalize a ride without participants")
    if payload.final_fare_pesewas < len(participants):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Final fare is too small to create positive pesewa obligations")

    shares = split_equal_fare(payload.final_fare_pesewas, [participant.id for participant in participants])
    ride.final_fare_pesewas = payload.final_fare_pesewas
    ride.currency = currency
    for participant in participants:
        participant.fare_share_pesewas = shares[participant.id]
        db.add(models.Payment(
            participant_id=participant.id,
            amount_pesewas=shares[participant.id],
            currency=currency,
            status=models.PaymentStatus.pending,
        ))
        add_notification(
            db,
            participant.user_id,
            models.NotificationType.payment_update,
            "Fare is ready",
            f"Your share for ride #{ride.id} is {currency} {shares[participant.id] / 100:.2f}.",
            ride.id,
        )
    db.commit()
    db.refresh(ride)
    return ride
