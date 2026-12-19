from fastapi import HTTPException, status
from geoalchemy2.elements import WKTElement
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import models, schemas


ALLOWED_RIDE_TRANSITIONS = {
    models.RideStatus.gathering_passengers: {
        models.RideStatus.ready_for_matching,
        models.RideStatus.cancelled,
    },
    models.RideStatus.ready_for_matching: {
        models.RideStatus.matching,
        models.RideStatus.cancelled,
    },
    models.RideStatus.matching: {
        models.RideStatus.ready_for_matching,
        models.RideStatus.driver_assigned,
        models.RideStatus.cancelled,
    },
    models.RideStatus.driver_assigned: {
        models.RideStatus.in_progress,
    },
    models.RideStatus.in_progress: {models.RideStatus.completed},
    models.RideStatus.completed: set(),
    models.RideStatus.cancelled: set(),
    models.RideStatus.expired: set(),
}


def ensure_ride_transition(current: models.RideStatus, target: models.RideStatus) -> None:
    if target not in ALLOWED_RIDE_TRANSITIONS.get(current, set()):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Ride cannot transition from {current.value} to {target.value}",
        )


def ensure_participant_can_leave(ride: models.Ride) -> None:
    if ride.status != models.RideStatus.gathering_passengers:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The participant list is frozen once matching begins.",
        )


def create_ride(
    ride: schemas.RideCreate,
    current_user: models.User,
    db: Session,
):
    """Create a ride and add its creator as the first participant."""
    if not current_user.is_active or current_user.role != models.Role.passenger:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only active passengers can create rides.",
        )

    if ride.idempotency_key:
        existing_ride = db.query(models.Ride).filter(
            models.Ride.creator_id == current_user.id,
            models.Ride.idempotency_key == ride.idempotency_key,
        ).first()
        if existing_ride:
            return existing_ride, True

    # PostGIS POINT values use x=longitude followed by y=latitude.
    pickup_point = WKTElement(
        f"POINT({ride.pickup_location.longitude} {ride.pickup_location.latitude})",
        srid=4326,
    )
    dropoff_point = WKTElement(
        f"POINT({ride.dropoff_location.longitude} {ride.dropoff_location.latitude})",
        srid=4326,
    )

    try:
        new_ride = models.Ride(
            creator_id=current_user.id,
            pickup_location=pickup_point,
            dropoff_location=dropoff_point,
            pickup_label=ride.pickup_label,
            dropoff_label=ride.dropoff_label,
            capacity=ride.capacity,
            estimated_fare_pesewas=ride.estimated_fare_pesewas,
            currency=ride.currency,
            idempotency_key=ride.idempotency_key,
            status=models.RideStatus.gathering_passengers,
        )
        db.add(new_ride)
        db.flush()  # Obtain the ride ID before inserting its participant row.

        db.add(
            models.RideParticipant(
                ride_id=new_ride.id,
                user_id=current_user.id,
                is_creator=True,
            )
        )
        db.commit()
        db.refresh(new_ride)
        return new_ride, False
    except IntegrityError:
        # Keep ride creation atomic: never persist a ride without its creator.
        db.rollback()
        if ride.idempotency_key:
            existing_ride = db.query(models.Ride).filter(
                models.Ride.creator_id == current_user.id,
                models.Ride.idempotency_key == ride.idempotency_key,
            ).first()
            if existing_ride:
                return existing_ride, True
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,detail="there has been a conflict")
    


def get_ride(
    current_user: models.User,
    db: Session,
    ride_id: int,
):
    ride = db.query(models.Ride).filter(models.Ride.id == ride_id).first()
    if not ride:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Ride not found",
        )

    is_participant = any(
        participant.user_id == current_user.id
        for participant in ride.participants
    )

    if not is_participant and ride.driver_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this ride.",
        )

    return ride
