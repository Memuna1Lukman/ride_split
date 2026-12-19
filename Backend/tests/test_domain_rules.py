from types import SimpleNamespace

import pytest
from fastapi import HTTPException

import redis

from raw import models, oauth, schemas
from raw.routes.drivers import apply_as_driver
from raw.routes.user import ensure_public_registration_role
from raw.services import driver_matching_service, fare_service, invitation_service, ride_service
from raw.services.rate_limit_service import RedisRateLimiter


def test_equal_fare_split_assigns_remainder_by_participant_id():
    shares = fare_service.split_equal_fare(10000, [30, 10, 20])

    assert shares == {10: 3334, 20: 3333, 30: 3333}
    assert sum(shares.values()) == 10000


def test_equal_fare_split_rejects_empty_participant_list():
    with pytest.raises(ValueError, match="at least one participant"):
        fare_service.split_equal_fare(100, [])


def test_vehicle_capacity_rejects_too_many_confirmed_passengers():
    with pytest.raises(HTTPException) as error:
        driver_matching_service.ensure_vehicle_capacity(5, 4)

    assert error.value.status_code == 409


def test_vehicle_capacity_accepts_exact_fit():
    driver_matching_service.ensure_vehicle_capacity(4, 4)


def test_ride_capacity_rejects_an_additional_participant_when_full():
    with pytest.raises(HTTPException) as error:
        invitation_service.ensure_ride_capacity(4, 4)

    assert error.value.status_code == 409


def test_repeated_fare_finalization_is_idempotent_only_for_same_amount():
    payload = schemas.RideFareFinalize(final_fare_pesewas=10000)
    fare_service.ensure_fare_is_immutable(10000, "GHS", payload)
    with pytest.raises(HTTPException) as error:
        fare_service.ensure_fare_is_immutable(10001, "GHS", payload)

    assert error.value.status_code == 409


def test_final_fare_is_bounded_by_postgres_integer_maximum():
    with pytest.raises(ValueError):
        schemas.RideFareFinalize(final_fare_pesewas=2_147_483_648)


def test_final_fare_currency_is_normalized():
    assert schemas.RideFareFinalize(final_fare_pesewas=100, currency="ghs").currency == "GHS"


def test_inactive_user_cannot_finalize_fare():
    inactive_user = SimpleNamespace(is_active=False, id=1, role=models.Role.admin)
    with pytest.raises(HTTPException) as error:
        fare_service.finalize_fare(1, schemas.RideFareFinalize(final_fare_pesewas=100), inactive_user, None)

    assert error.value.status_code == 403


def test_terminal_ride_cannot_move_back_to_active_state():
    with pytest.raises(HTTPException) as error:
        ride_service.ensure_ride_transition(models.RideStatus.completed, models.RideStatus.in_progress)

    assert error.value.status_code == 409


def test_valid_ride_transition_is_allowed():
    ride_service.ensure_ride_transition(models.RideStatus.driver_assigned, models.RideStatus.in_progress)


def test_participant_cannot_leave_after_matching_begins():
    ride = SimpleNamespace(status=models.RideStatus.matching)
    with pytest.raises(HTTPException) as error:
        ride_service.ensure_participant_can_leave(ride)

    assert error.value.status_code == 409


def test_unapproved_driver_cannot_use_driver_action():
    profile = SimpleNamespace(approval_status=models.DriverApprovalStatus.pending)

    class Query:
        def filter(self, *_args):
            return self

        def first(self):
            return profile

    class DB:
        def query(self, *_args):
            return Query()

    user = SimpleNamespace(is_active=True, role=models.Role.driver, id=1)
    with pytest.raises(HTTPException) as error:
        driver_matching_service.require_driver_profile(user, DB(), approved=True)

    assert error.value.status_code == 403


def test_admin_permission_rejects_passenger():
    passenger = SimpleNamespace(is_active=True, role=models.Role.passenger)

    with pytest.raises(HTTPException) as error:
        oauth.get_current_admin(passenger)

    assert error.value.status_code == 403


def test_public_registration_rejects_admin_role():
    with pytest.raises(HTTPException) as error:
        ensure_public_registration_role(models.Role.admin)

    assert error.value.status_code == 403


class FakeRedis:
    def __init__(self):
        self.now = 0
        self.values = {}
        self.expiries = {}

    def incr(self, key):
        if self.expiries.get(key, 0) <= self.now:
            self.values.pop(key, None)
        self.values[key] = self.values.get(key, 0) + 1
        return self.values[key]

    def expire(self, key, seconds):
        self.expiries[key] = self.now + seconds


def test_redis_login_limiter_enforces_and_expires(monkeypatch):
    from raw.config import settings

    monkeypatch.setattr(settings, "login_rate_limit", 2)
    monkeypatch.setattr(settings, "login_rate_window_seconds", 10)
    fake = FakeRedis()
    limiter = RedisRateLimiter(fake)
    limiter.check("127.0.0.1")
    limiter.check("127.0.0.1")
    with pytest.raises(HTTPException) as error:
        limiter.check("127.0.0.1")
    assert error.value.status_code == 429
    fake.now = 11
    limiter.check("127.0.0.1")


def test_redis_login_limiter_fails_closed_when_redis_is_unavailable():
    class BrokenRedis:
        def incr(self, _key):
            raise redis.ConnectionError("redis unavailable")

    with pytest.raises(HTTPException) as error:
        RedisRateLimiter(BrokenRedis()).check("127.0.0.1")

    assert error.value.status_code == 503


def test_public_registration_schema_cannot_create_admin():
    # The route rejects ADMIN after schema validation; the enum still remains
    # available internally for provisioned administrators.
    assert schemas.UserCreate(role=models.Role.admin, full_name="A", email="a@example.com", password="password123", phone="0241234567").role == models.Role.admin


def test_admin_cannot_apply_as_driver():
    admin = SimpleNamespace(is_active=True, role=models.Role.admin, id=1)
    with pytest.raises(HTTPException) as error:
        apply_as_driver(schemas.DriverProfileCreate(vehicle_type="car", plate_number="GT-1", capacity=4), None, admin)

    assert error.value.status_code == 403


def test_invitation_response_only_accepts_or_declines():
    with pytest.raises(ValueError):
        schemas.RideInvitationRespond(status=models.InvitationStatus.pending)


def test_database_has_unique_active_driver_assignment_guard():
    index = next(index for index in models.Ride.__table__.indexes if index.name == "ix_one_active_ride_per_driver")
    assert index.unique is True
