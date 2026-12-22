"""add persisted user notifications

Revision ID: 5b2c3d4e5f6a
Revises: 4a1b2c3d4e5f
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "5b2c3d4e5f6a"
down_revision: Union[str, Sequence[str], None] = "4a1b2c3d4e5f"
branch_labels = None
depends_on = None


def upgrade() -> None:
    notification_type = sa.Enum(
        "INVITATION", "INVITATION_UPDATE", "DRIVER_APPLICATION", "RIDE_UPDATE", "PAYMENT_UPDATE",
        name="notification_type",
    )
    notification_type.create(op.get_bind(), checkfirst=True)
    notification_type = sa.Enum(
        "INVITATION", "INVITATION_UPDATE", "DRIVER_APPLICATION", "RIDE_UPDATE", "PAYMENT_UPDATE",
        name="notification_type",
        create_type=False,
    )
    op.create_table(
        "notifications",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("notification_type", notification_type, nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("ride_id", sa.Integer(), nullable=True),
        sa.Column("is_read", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["ride_id"], ["rides.id"], ondelete="SET NULL"),
    )
    op.create_index("ix_notifications_user_id", "notifications", ["user_id"])
    op.create_index("ix_notifications_ride_id", "notifications", ["ride_id"])
    op.create_index("ix_notifications_is_read", "notifications", ["is_read"])
    op.create_index("ix_notifications_created_at", "notifications", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_notifications_created_at", table_name="notifications")
    op.drop_index("ix_notifications_is_read", table_name="notifications")
    op.drop_index("ix_notifications_ride_id", table_name="notifications")
    op.drop_index("ix_notifications_user_id", table_name="notifications")
    op.drop_table("notifications")
    op.execute("DROP TYPE notification_type")
