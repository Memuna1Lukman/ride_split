"""add driver approval, administrator role, and payment attempts

Revision ID: 4a1b2c3d4e5f
Revises: 2e8e5a7bd11c
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "4a1b2c3d4e5f"
down_revision: Union[str, Sequence[str], None] = "2e8e5a7bd11c"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'ADMIN'")
    approval_status = sa.Enum("PENDING", "APPROVED", "REJECTED", name="driver_approval_status")
    approval_status.create(op.get_bind(), checkfirst=True)
    op.add_column(
        "driver_profiles",
        sa.Column("approval_status", approval_status, server_default="PENDING", nullable=True),
    )
    op.add_column("driver_profiles", sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("driver_profiles", sa.Column("approved_by_id", sa.Integer(), nullable=True))
    op.execute("UPDATE driver_profiles SET approval_status = 'PENDING' WHERE approval_status IS NULL")
    op.alter_column("driver_profiles", "approval_status", nullable=False)
    op.create_foreign_key(
        "fk_driver_profiles_approved_by",
        "driver_profiles",
        "users",
        ["approved_by_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.execute("""
        CREATE FUNCTION ensure_approved_driver_assignment() RETURNS trigger AS $$
        BEGIN
            IF NEW.driver_id IS NOT NULL
               AND (
                   TG_OP = 'INSERT'
                   OR NEW.driver_id IS DISTINCT FROM OLD.driver_id
                   OR NEW.status = 'DRIVER_ASSIGNED'
               )
               AND NOT EXISTS (
                   SELECT 1
                   FROM driver_profiles
                   WHERE user_id = NEW.driver_id
                     AND approval_status = 'APPROVED'
               ) THEN
                RAISE EXCEPTION 'driver must be approved before assignment';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        CREATE TRIGGER rides_require_approved_driver
        BEFORE INSERT OR UPDATE OF driver_id, status ON rides
        FOR EACH ROW EXECUTE FUNCTION ensure_approved_driver_assignment();
    """)

    op.create_table(
        "payment_attempts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("payment_id", sa.Integer(), nullable=False),
        sa.Column("provider", sa.String(length=50), nullable=False),
        sa.Column("provider_attempt_id", sa.String(length=255), nullable=True),
        sa.Column("status", sa.String(length=30), nullable=False),
        sa.Column("failure_reason", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["payment_id"], ["payments.id"], ondelete="CASCADE"),
        sa.UniqueConstraint("provider_attempt_id"),
    )
    op.create_index("ix_payment_attempts_payment_id", "payment_attempts", ["payment_id"])


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS rides_require_approved_driver ON rides")
    op.execute("DROP FUNCTION IF EXISTS ensure_approved_driver_assignment()")
    op.drop_index("ix_payment_attempts_payment_id", table_name="payment_attempts")
    op.drop_table("payment_attempts")
    op.drop_constraint("fk_driver_profiles_approved_by", "driver_profiles", type_="foreignkey")
    op.drop_column("driver_profiles", "approved_by_id")
    op.drop_column("driver_profiles", "approved_at")
    op.drop_column("driver_profiles", "approval_status")
    op.execute("DROP TYPE driver_approval_status")
    # PostgreSQL cannot remove an enum value safely in a reversible migration.
    # ADMIN remains in user_role on downgrade.
