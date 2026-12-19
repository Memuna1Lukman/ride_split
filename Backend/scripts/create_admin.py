"""Provision an administrator without exposing a public admin-registration route."""

import argparse
import getpass
import sys

from pydantic import EmailStr, TypeAdapter, ValidationError
from sqlalchemy.exc import IntegrityError

from raw import models, utils
from raw.database import SessionLocal


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Create a Ride Split administrator")
    parser.add_argument("--email", required=True, help="Administrator email address")
    parser.add_argument("--full-name", required=True, help="Administrator display name")
    parser.add_argument("--phone", required=True, help="Unique administrator phone number")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    password = getpass.getpass("Administrator password: ")
    confirmation = getpass.getpass("Confirm password: ")
    if len(password) < 8:
        print("Password must be at least 8 characters.", file=sys.stderr)
        return 2
    if password != confirmation:
        print("Passwords do not match.", file=sys.stderr)
        return 2

    db = SessionLocal()
    try:
        normalized_email = args.email.strip().lower()
        try:
            normalized_email = str(TypeAdapter(EmailStr).validate_python(normalized_email))
        except ValidationError:
            print("Invalid administrator email address.", file=sys.stderr)
            return 2
        if db.query(models.User).filter(
            (models.User.email == normalized_email) | (models.User.phone == args.phone.strip())
        ).first():
            print("A user with that email or phone already exists.", file=sys.stderr)
            return 1
        db.add(models.User(
            full_name=args.full_name.strip(),
            email=normalized_email,
            phone=args.phone.strip(),
            password_hash=utils.get_password_hash(password),
            role=models.Role.admin,
            is_active=True,
        ))
        db.commit()
        print(f"Administrator {normalized_email} created.")
        return 0
    except IntegrityError:
        db.rollback()
        print("Could not create administrator: email or phone is already in use.", file=sys.stderr)
        return 1
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
