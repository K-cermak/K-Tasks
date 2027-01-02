import re
import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.errors import (
    ConflictError,
    ForbiddenError,
    InvalidInputError,
    TooManyRequestsError,
    UnauthorizedError,
)
from app.models import Page, User
from app.schemas.account import Me, NewAccountDevice, ProfileUpdate
from app.services import admin, clock, credentials, reminders, seed, sessions, zones
from app.services.throttle import LoginThrottle

MIN_PASSWORD_LENGTH = 10
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+$")


def normalize_email(email: str) -> str:
    normalized = email.strip().lower()
    if not _EMAIL.match(normalized):
        raise InvalidInputError("invalid_email", "Enter a valid e-mail address")
    return normalized


def check_password(password: str) -> None:
    if len(password) < MIN_PASSWORD_LENGTH:
        raise InvalidInputError("password_too_short", f"Use at least {MIN_PASSWORD_LENGTH} characters")


def check_display_name(display_name: str) -> str:
    name = display_name.strip()
    if not name:
        raise InvalidInputError("display_name_required", "Enter a display name")
    return name


def user_count(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(User)) or 0


def get_by_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(User.email == email.strip().lower()))


def add_user(db: Session, user: User, device: NewAccountDevice | None) -> User:
    """Stores a new account with what its device told about it, and gives it its first data."""
    device = device or NewAccountDevice()
    user.timezone = device.timezone if device.timezone in zones.ZONES else "UTC"
    user.device_locale = device.device_locale
    user.seq = 0
    db.add(user)
    db.flush()
    seed.first_run(db, user)
    return user


def create_user(
    db: Session,
    *,
    email: str,
    display_name: str,
    password: str,
    device: NewAccountDevice | None = None,
    is_admin: bool = False,
) -> User:
    email = normalize_email(email)
    display_name = check_display_name(display_name)
    check_password(password)
    if get_by_email(db, email) is not None:
        raise ConflictError("email_taken", "An account with this e-mail address already exists")
    user = User(
        id=str(uuid.uuid4()),
        email=email,
        display_name=display_name,
        password_hash=credentials.hash_password(password),
        is_admin=is_admin,
        is_active=True,
        created_at=clock.now_ms(),
    )
    return add_user(db, user, device)


def setup_admin(
    db: Session, *, email: str, display_name: str, password: str, device: NewAccountDevice | None = None
) -> User:
    if user_count(db) > 0:
        raise ConflictError("setup_done", "The instance is already set up")
    return create_user(
        db, email=email, display_name=display_name, password=password, device=device, is_admin=True
    )


def authenticate(db: Session, throttle: LoginThrottle, *, email: str, password: str, ip: str) -> User:
    """Check credentials. Unknown e-mail and wrong password look the same to the caller."""
    account = email.strip().lower()
    retry_after = throttle.retry_after(account, ip)
    if retry_after:
        raise TooManyRequestsError(retry_after)
    user = get_by_email(db, account)
    if not credentials.verify_password(user.password_hash if user else None, password) or user is None:
        throttle.failed(account, ip)
        raise UnauthorizedError("The e-mail address or password is not correct")
    if not user.is_active:
        raise ForbiddenError("account_disabled", "This account has been deactivated")
    throttle.succeeded(account)
    assert user.password_hash is not None
    if credentials.password_needs_rehash(user.password_hash):
        user.password_hash = credentials.hash_password(password)
    return user


def to_me(user: User) -> Me:
    return Me(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        is_admin=user.is_admin,
        locale=user.locale,
        theme=user.theme,  # pyright: ignore[reportArgumentType]
        time_format=user.time_format,  # pyright: ignore[reportArgumentType]
        timezone=user.timezone,
        week_start=user.week_start,  # pyright: ignore[reportArgumentType]
        device_locale=user.device_locale,
        email_reminders_enabled=user.email_reminders_enabled,
        home_page_id=user.home_page_id,
        start_screen=user.start_screen,  # pyright: ignore[reportArgumentType]
        hidden_screens=user.hidden_screens,  # pyright: ignore[reportArgumentType]
        new_dataset_count=user.new_dataset_count,
        new_block_header=user.new_block_header,
        totp_enabled=user.totp_enabled,
        has_password=user.password_hash is not None,
        oidc_linked=user.oidc_subject is not None,
    )


def _live_page(db: Session, user: User, page_id: str | None) -> str | None:
    if page_id is None:
        return None
    page = db.get(Page, (user.id, page_id))
    if page is None or page.deleted:
        raise InvalidInputError("invalid_page", "There is no such page")
    return page_id


def update_profile(db: Session, user: User, update: ProfileUpdate) -> User:
    if update.display_name is not None:
        user.display_name = check_display_name(update.display_name)
    if update.locale is not None:
        user.locale = update.locale
    if update.theme is not None:
        user.theme = update.theme
    if update.time_format is not None:
        user.time_format = update.time_format
    if update.timezone is not None and update.timezone != user.timezone:
        user.timezone = zones.check_zone(update.timezone)
        reminders.refresh_user(db, user)
    if update.week_start is not None:
        user.week_start = update.week_start
    if update.device_locale is not None:
        user.device_locale = update.device_locale
    if update.email_reminders_enabled is not None:
        user.email_reminders_enabled = update.email_reminders_enabled
    if "home_page_id" in update.model_fields_set:
        user.home_page_id = _live_page(db, user, update.home_page_id)
    if update.start_screen is not None:
        user.start_screen = update.start_screen
    if update.hidden_screens is not None:
        user.hidden_screens = sorted(set(update.hidden_screens))
    if update.new_dataset_count is not None:
        user.new_dataset_count = update.new_dataset_count
    if update.new_block_header is not None:
        user.new_block_header = update.new_block_header
    db.commit()
    return user


def change_password(db: Session, user: User, *, current: str, new: str, keep_session_id: str) -> None:
    if not credentials.verify_password(user.password_hash, current):
        raise InvalidInputError("wrong_password", "The current password is not correct")
    check_password(new)
    user.password_hash = credentials.hash_password(new)
    sessions.revoke_others(db, user.id, keep_session_id)
    db.commit()


def set_password(db: Session, user: User, password: str) -> None:
    """Set a new password and sign the user out everywhere, for reset links and the CLI."""
    check_password(password)
    user.password_hash = credentials.hash_password(password)
    sessions.revoke_all(db, user.id)


def delete_account(db: Session, user: User, *, password: str | None, email: str | None) -> None:
    """Deletes the user's own account with all their data (SPEC 7, Accounts).

    Confirmed by the password, or by the e-mail address for an account that signs in only through
    single sign-on. The last active admin cannot leave.
    """
    if user.password_hash is not None:
        if not credentials.verify_password(user.password_hash, password or ""):
            raise InvalidInputError("wrong_password", "The current password is not correct")
    elif (email or "").strip().lower() != user.email:
        raise InvalidInputError("wrong_email", "The e-mail address does not match this account")
    admin.ensure_admin_remains(db, user)
    # Sessions, tokens and all synced data go with the user through ON DELETE CASCADE; image files
    # nobody references any more go with the nightly clean-up.
    db.delete(user)
    db.commit()
