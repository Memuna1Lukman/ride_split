from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from .. import models, oauth, schemas
from ..database import get_db
from ..services.notification_service import add_notification


router = APIRouter(tags=["Administration"], prefix="/admin")


@router.get("/drivers", response_model=list[schemas.DriverApplicantOut])
def list_driver_applications(
    approval_status: models.DriverApprovalStatus | None = None,
    db: Session = Depends(get_db),
    _admin: models.User = Depends(oauth.get_current_admin),
):
    query = db.query(models.DriverProfile)
    if approval_status is not None:
        query = query.filter(models.DriverProfile.approval_status == approval_status)
    return query.order_by(models.DriverProfile.user_id.asc()).all()


@router.patch("/drivers/{driver_id}/approval", response_model=schemas.DriverProfileOut)
def decide_driver_application(
    driver_id: int,
    approval_status: models.DriverApprovalStatus,
    db: Session = Depends(get_db),
    admin: models.User = Depends(oauth.get_current_admin),
):
    profile = (
        db.query(models.DriverProfile)
        .filter(models.DriverProfile.user_id == driver_id)
        .with_for_update()
        .first()
    )
    if not profile:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Driver application not found")
    if approval_status == models.DriverApprovalStatus.pending:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="An admin must approve or reject an application")

    profile.approval_status = approval_status
    profile.approved_by_id = admin.id
    profile.approved_at = datetime.now(timezone.utc) if approval_status == models.DriverApprovalStatus.approved else None
    if approval_status == models.DriverApprovalStatus.rejected:
        profile.status = models.DriverStatus.offline
    add_notification(
        db,
        profile.user_id,
        models.NotificationType.driver_application,
        "Driver application updated",
        f"Your driver application was {approval_status.value.lower()}.",
    )
    db.commit()
    db.refresh(profile)
    return profile
