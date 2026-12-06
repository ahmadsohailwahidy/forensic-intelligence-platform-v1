from sqlalchemy.orm import Session

from .models import Audit, User


def record(db: Session, action: str, actor: User | str, target: str = "", detail: str = ""):
    db.add(Audit(
        action=action,
        actor=actor.username if isinstance(actor, User) else actor,
        target=target[:100],
        detail=detail[:400],
    ))
