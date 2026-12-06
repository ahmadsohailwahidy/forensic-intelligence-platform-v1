"""Create lab accounts after the schema has been migrated."""
import os

from sqlalchemy import select

from .audit import record
from .auth import CreateUser, DEMO_ACCOUNTS, hasher
from .config import Config
from .database import engine_for, sessions_for
from .models import LabSettings, User


def seed(config: Config):
    config.data_dir.mkdir(parents=True, exist_ok=True)
    with sessions_for(engine_for(config.database_url))() as db:
        if db.get(LabSettings, 1) is None:
            db.add(LabSettings(id=1))
        accounts = DEMO_ACCOUNTS.copy() if config.demo else {}
        if not config.demo and db.scalar(select(User.id).where(User.role == "administrator", User.active.is_(True)).limit(1)) is None:
            password = os.getenv("FORENSIGHT_ADMIN_PASSWORD", "")
            if len(password) < 12:
                raise SystemExit("Set FORENSIGHT_ADMIN_PASSWORD to at least 12 characters for the first start.")
            accounts[os.getenv("FORENSIGHT_ADMIN_USERNAME", "admin")] = ("Lab Administrator", "administrator", password)
        for username, (name, role, password) in accounts.items():
            values = CreateUser(username=username, name=name, role=role, password=password)
            if db.scalar(select(User.id).where(User.username == values.username)) is None:
                db.add(User(username=values.username, name=values.name, role=values.role, password_hash=hasher.hash(password)))
                record(db, "account.bootstrap", "system", values.username, values.role)
        db.commit()


if __name__ == "__main__":
    seed(Config.from_env())
