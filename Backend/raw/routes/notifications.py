from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from .. import models, oauth, schemas
from ..database import get_db
from ..services.notification_service import mark_read


router = APIRouter(tags=["Notifications"], prefix="/notifications")


@router.get("/", response_model=list[schemas.NotificationOut])
def list_notifications(
    unread_only: bool = False,
    limit: int = 50,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(oauth.get_current_user),
):
    query = db.query(models.Notification).filter(models.Notification.user_id == current_user.id)
    if unread_only:
        query = query.filter(models.Notification.is_read.is_(False))
    return query.order_by(models.Notification.created_at.desc()).limit(min(limit, 100)).all()


@router.get("/unread-count", response_model=schemas.NotificationReadOut)
def unread_count(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(oauth.get_current_user),
):
    count = db.query(models.Notification).filter(
        models.Notification.user_id == current_user.id,
        models.Notification.is_read.is_(False),
    ).count()
    return {"unread_count": count}


@router.patch("/{notification_id}/read", response_model=schemas.NotificationOut)
def read_notification(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(oauth.get_current_user),
):
    notification = db.query(models.Notification).filter(
        models.Notification.id == notification_id,
        models.Notification.user_id == current_user.id,
    ).first()
    if not notification:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found")
    mark_read(notification)
    db.commit()
    db.refresh(notification)
    return notification


@router.patch("/read-all", response_model=schemas.NotificationReadOut)
def read_all_notifications(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(oauth.get_current_user),
):
    db.query(models.Notification).filter(
        models.Notification.user_id == current_user.id,
        models.Notification.is_read.is_(False),
    ).update({"is_read": True, "read_at": datetime.now(timezone.utc)}, synchronize_session=False)
    db.commit()
    return {"unread_count": 0}
