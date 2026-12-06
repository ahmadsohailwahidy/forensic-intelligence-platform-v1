from datetime import timedelta
from hashlib import sha256
import secrets
from typing import Annotated, Literal

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, StringConstraints
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from .audit import record
from .database import Database, iso, now
from .models import Audit, User, WebSession


router = APIRouter()
COOKIE = "forensight_session"
Role = Literal["administrator", "operator", "analyst"]
Username = Annotated[str, StringConstraints(to_lower=True, strip_whitespace=True, min_length=3, max_length=40, pattern=r"^[a-z0-9][a-z0-9_.-]+$")]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]
Password = Annotated[str, StringConstraints(min_length=12, max_length=128)]
hasher = PasswordHasher(time_cost=3, memory_cost=32768, parallelism=2)
DUMMY_HASH = hasher.hash(secrets.token_urlsafe(24))

DEMO_ACCOUNTS: dict[str, tuple[str, str, str]] = {
    "operator": ("Lab Operator", "operator", "ForenSight-Operator!"),
    "analyst": ("Lab Analyst", "analyst", "ForenSight-Analyst!"),
    "admin": ("Lab Administrator", "administrator", "ForenSight-Admin!"),
}


class Login(BaseModel):
    username: Username
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]


class CreateUser(BaseModel):
    username: Username
    name: Name
    role: Role
    password: Password


class ChangeUser(BaseModel):
    role: Role
    active: bool
    password: Password | None = None


def digest(token: str) -> str:
    return sha256(token.encode()).hexdigest()


def user_view(user: User) -> dict:
    return {
        "id": user.id,
        "username": user.username,
        "name": user.name,
        "role": user.role,
        "active": user.active,
        "created_at": iso(user.created_at),
    }


def signed_in(request: Request, db: Database) -> User:
    token = request.cookies.get(COOKIE, "")
    if token and len(token) <= 128:
        user = db.scalar(
            select(User).join(WebSession)
            .where(WebSession.digest == digest(token), WebSession.expires_at > now(), User.active.is_(True))
        )
        if user is not None:
            return user
    raise HTTPException(401, "Sign in to access the laboratory.")


CurrentUser = Annotated[User, Depends(signed_in)]


def roles(*allowed: str):
    def check(user: CurrentUser) -> User:
        if user.role not in allowed:
            raise HTTPException(403, "Your role does not have permission for this action.")
        return user
    return Depends(check)


Admin = Annotated[User, roles("administrator")]
Operator = Annotated[User, roles("operator")]
Analyst = Annotated[User, roles("analyst")]
Reporter = Annotated[User, roles("administrator", "analyst")]


@router.get("/auth/config")
def login_config(request: Request):
    return {"demo": request.app.state.config.demo}


@router.post("/auth/login")
def login(payload: Login, request: Request, response: Response, db: Database):
    peer = request.client.host if request.client else "local"
    recent = now() - timedelta(minutes=10)
    failures = db.scalar(select(func.count()).select_from(Audit).where(
        Audit.action == "auth.denied", Audit.created_at >= recent, Audit.target == peer
    ))
    account_failures = db.scalar(select(func.count()).select_from(Audit).where(
        Audit.action == "auth.denied", Audit.created_at >= recent, Audit.actor == payload.username
    ))
    if failures >= 50 or account_failures >= 10:
        raise HTTPException(429, "Too many sign-in attempts. Try again in ten minutes.")

    user = db.scalar(select(User).where(User.username == payload.username))
    try:
        correct = hasher.verify(user.password_hash if user else DUMMY_HASH, payload.password)
    except VerificationError:
        correct = False
    if not user or not (correct and user.active):
        record(db, "auth.denied", payload.username, peer, "Invalid credentials or inactive account")
        db.commit()
        raise HTTPException(401, "The username or password is incorrect.")

    previous = request.cookies.get(COOKIE, "")
    if previous and len(previous) <= 128:
        db.execute(delete(WebSession).where(WebSession.digest == digest(previous)))
    db.execute(delete(WebSession).where(WebSession.expires_at <= now()))
    if hasher.check_needs_rehash(user.password_hash):
        user.password_hash = hasher.hash(payload.password)
    token = secrets.token_urlsafe(32)
    max_age = request.app.state.config.session_hours * 3600
    db.add(WebSession(digest=digest(token), user_id=user.id, expires_at=now() + timedelta(seconds=max_age)))
    record(db, "auth.login", user)
    db.commit()
    response.set_cookie(
        COOKIE, token, max_age=max_age, httponly=True, samesite="strict",
        secure=request.app.state.config.secure_cookie or request.url.scheme == "https",
    )
    return user_view(user)


@router.get("/auth/me")
def me(user: CurrentUser):
    return user_view(user)


@router.post("/auth/logout", status_code=204)
def logout(user: CurrentUser, request: Request, response: Response, db: Database):
    db.execute(delete(WebSession).where(WebSession.digest == digest(request.cookies[COOKIE])))
    record(db, "auth.logout", user)
    db.commit()
    response.delete_cookie(COOKIE)
    response.status_code = 204


@router.get("/admin/users")
def list_users(_: Admin, db: Database):
    return [user_view(user) for user in db.scalars(select(User).order_by(User.username))]


@router.post("/admin/users", status_code=201)
def create_user(payload: CreateUser, admin: Admin, db: Database):
    user = User(
        username=payload.username, name=payload.name, role=payload.role,
        password_hash=hasher.hash(payload.password),
    )
    db.add(user)
    record(db, "account.created", admin, payload.username, payload.role)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(409, "That username is already in use.") from error
    return user_view(user)


@router.patch("/admin/users/{user_id}")
def change_user(user_id: str, payload: ChangeUser, admin: Admin, db: Database):
    active_admins = db.scalars(
        select(User).where(User.role == "administrator", User.active.is_(True))
        .order_by(User.id).with_for_update()
    ).all()
    user = db.scalar(select(User).where(User.id == user_id).with_for_update())
    if user is None:
        raise HTTPException(404, "Account not found.")
    if user.role == "administrator" and user.active and len(active_admins) == 1:
        if payload.role != "administrator" or not payload.active:
            raise HTTPException(409, "Keep at least one active administrator.")
    revoke = user.role != payload.role or user.active != payload.active or payload.password
    user.role = payload.role
    user.active = payload.active
    if payload.password:
        user.password_hash = hasher.hash(payload.password)
    if revoke:
        db.execute(delete(WebSession).where(WebSession.user_id == user.id))
    detail = f"{payload.role}; {'active' if payload.active else 'disabled'}"
    if payload.password:
        detail += "; password reset"
    record(db, "account.updated", admin, user.username, detail)
    db.commit()
    return user_view(user)
