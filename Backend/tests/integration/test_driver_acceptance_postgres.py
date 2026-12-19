"""Real PostgreSQL concurrency tests.

Run only against a disposable, dedicated Postgres/PostGIS database:

    TEST_DATABASE_URL=postgresql+psycopg://dispatch:dispatch@localhost:15432/dispatch_test \
      ./venv/bin/python -m pytest -m integration

The test drops and recreates all application tables in that database. Never
point TEST_DATABASE_URL at a development or production database.
"""

from concurrent.futures import ThreadPoolExecutor
import os
import threading

import pytest
from fastapi import HTTPException
from geoalchemy2.elements import WKTElement
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

from raw import models, schemas
from raw.database import Base
from raw.services.driver_matching_service import respond_to_offer


DATABASE_URL = os.getenv("TEST_DATABASE_URL")
pytestmark = pytest.mark.integration


@pytest.fixture(scope="module")
def db_factory():
    if not DATABASE_URL:
        pytest.skip("Set TEST_DATABASE_URL to a dedicated PostgreSQL/PostGIS database")
    engine = create_engine(DATABASE_URL, poolclass=NullPool)
    with engine.begin() as connection:
        connection.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    yield factory
    Base.metadata.drop_all(engine)
    engine.dispose()


def seed_competing_offers(factory):
    db = factory()
    creator = models.User(full_name="Creator", email="creator@test.invalid", phone="0200000001", password_hash="x")
    driver_one = models.User(full_name="Driver One", email="driver1@test.invalid", phone="0200000002", password_hash="x", role=models.Role.driver)
    driver_two = models.User(full_name="Driver Two", email="driver2@test.invalid", phone="0200000003", password_hash="x", role=models.Role.driver)
    db.add_all([creator, driver_one, driver_two])
    db.flush()
    db.add_all([
        models.DriverProfile(user_id=driver_one.id, vehicle_type="car", plate_number="TEST-1", capacity=4, status=models.DriverStatus.available, approval_status=models.DriverApprovalStatus.approved),
        models.DriverProfile(user_id=driver_two.id, vehicle_type="car", plate_number="TEST-2", capacity=4, status=models.DriverStatus.available, approval_status=models.DriverApprovalStatus.approved),
    ])
    ride = models.Ride(
        creator_id=creator.id,
        pickup_location=WKTElement("POINT(-0.18 5.56)", srid=4326),
        dropoff_location=WKTElement("POINT(-0.19 5.57)", srid=4326),
        capacity=2,
        currency="GHS",
        status=models.RideStatus.matching,
    )
    db.add(ride)
    db.flush()
    db.add(models.RideParticipant(ride_id=ride.id, user_id=creator.id, is_creator=True))
    first = models.DriverOffer(ride_id=ride.id, driver_id=driver_one.id, status=models.OfferStatus.sent)
    second = models.DriverOffer(ride_id=ride.id, driver_id=driver_two.id, status=models.OfferStatus.sent)
    db.add_all([first, second])
    db.commit()
    ids = (ride.id, first.id, second.id, driver_one.id, driver_two.id)
    db.close()
    return ids


def test_competing_acceptances_assign_one_driver_and_no_conflicts(db_factory):
    ride_id, first_offer_id, second_offer_id, first_driver_id, second_driver_id = seed_competing_offers(db_factory)
    db = db_factory()
    existing_ride = models.Ride(
        creator_id=db.query(models.RideParticipant).filter_by(ride_id=ride_id).one().user_id,
        driver_id=first_driver_id,
        pickup_location=WKTElement("POINT(-0.20 5.56)", srid=4326),
        dropoff_location=WKTElement("POINT(-0.21 5.57)", srid=4326),
        capacity=1,
        currency="GHS",
        status=models.RideStatus.driver_assigned,
    )
    db.add(existing_ride)
    db.commit()
    db.close()
    barrier = threading.Barrier(2)

    def accept(offer_id, driver_id):
        db = db_factory()
        try:
            driver = db.query(models.User).filter_by(id=driver_id).one()
            barrier.wait()
            respond_to_offer(offer_id, schemas.DriverOfferRespond(status=models.OfferStatus.accepted), driver, db)
            return "accepted"
        except Exception as error:  # the losing transaction should return a domain conflict
            return error
        finally:
            db.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(accept, (first_offer_id, second_offer_id), (first_driver_id, second_driver_id)))

    assert sum(result == "accepted" for result in results) == 1
    loser = next(result for result in results if result != "accepted")
    assert isinstance(loser, HTTPException)
    assert loser.status_code == 409
    db = db_factory()
    ride = db.query(models.Ride).filter_by(id=ride_id).one()
    active_rides = db.query(models.Ride).filter(
        models.Ride.driver_id.isnot(None),
        models.Ride.status.in_((models.RideStatus.driver_assigned, models.RideStatus.in_progress)),
    ).all()
    assert ride.status == models.RideStatus.driver_assigned
    assert len(active_rides) == 2
    assert len({active_ride.driver_id for active_ride in active_rides}) == 2
    assert all(
        sum(active_ride.driver_id == driver_id for active_ride in active_rides) <= 1
        for driver_id in (first_driver_id, second_driver_id)
    )
    db.close()
