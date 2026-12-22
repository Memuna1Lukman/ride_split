from datetime import datetime, timezone

from sqlalchemy.orm import Session

from .. import models


def add_notification(
    db: Session,
    user_id: int,
    notification_type: models.NotificationType,
    title: str,
    body: str,
    ride_id: int | None = None,
) -> models.Notification:
    notification = models.Notification(
        user_id=user_id,
        notification_type=notification_type,
        title=title,
        body=body,
        ride_id=ride_id,
    )
    db.add(notification)
    return notification


def mark_read(notification: models.Notification) -> models.Notification:
    notification.is_read = True
    notification.read_at = datetime.now(timezone.utc)
    return notification
