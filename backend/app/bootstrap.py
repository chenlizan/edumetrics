import argparse
from getpass import getpass
from sqlalchemy import select

from .db import SessionLocal
from .models import Region, User
from .security import hasher, new_id


def main():
    parser = argparse.ArgumentParser(description="Create the first bureau administrator")
    parser.add_argument("--region-id", required=True)
    parser.add_argument("--region-name", required=True)
    parser.add_argument("--account", required=True)
    parser.add_argument("--name", required=True)
    args = parser.parse_args()
    password = getpass("Initial password (at least 10 characters): ")
    if len(password) < 10:
        parser.error("Password must contain at least 10 characters")
    with SessionLocal.begin() as db:
        if db.scalar(select(User.id)):
            parser.error("Bootstrap is only available before the first user exists")
        region = db.get(Region, args.region_id)
        if not region:
            db.add(Region(id=args.region_id, name=args.region_name))
            db.flush()
        db.add(User(id=new_id(), account=args.account, password_hash=hasher.hash(password), name=args.name, role="bureau", region_id=args.region_id))
    print("Initial administrator created")


if __name__ == "__main__":
    main()
