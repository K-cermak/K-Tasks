from sqlalchemy import text
from sqlalchemy.orm import Session

from app.branding import get_branding
from app.config import Settings
from app.models import Setting
from app.schemas.admin import InstanceSettings, InstanceSettingsUpdate, InstanceStatus
from app.schemas.public import PublicConfig
from app.services import accounts, captcha, limits, smtp, storage
from app.services.notify import push
from app.version import VERSION

_REGISTRATION = "registration_enabled"
_WEB_BLOCKS = "web_blocks_enabled"
_WEATHER_BLOCKS = "weather_blocks_enabled"
_CALENDAR_BLOCKS = "calendar_blocks_enabled"


def check_database(db: Session) -> None:
    db.execute(text("SELECT 1"))


def registration_enabled(db: Session) -> bool:
    row = db.get(Setting, _REGISTRATION)
    return row is not None and row.value == "true"


def web_blocks_enabled(db: Session) -> bool:
    """On unless an admin turned web blocks off (SPEC 7.7)."""
    row = db.get(Setting, _WEB_BLOCKS)
    return row is None or row.value == "true"


def weather_blocks_enabled(db: Session) -> bool:
    """On unless an admin turned weather blocks off (SPEC 7.11)."""
    row = db.get(Setting, _WEATHER_BLOCKS)
    return row is None or row.value == "true"


def calendar_blocks_enabled(db: Session) -> bool:
    """On unless an admin turned calendar blocks off (SPEC 7.13)."""
    row = db.get(Setting, _CALENDAR_BLOCKS)
    return row is None or row.value == "true"


def public_config(settings: Settings, db: Session) -> PublicConfig:
    return PublicConfig(
        app_name=get_branding().name,
        version=VERSION,
        setup_required=accounts.user_count(db) == 0,
        registration_open=registration_enabled(db),
        password_login_enabled=settings.password_login_enabled,
        oidc_enabled=settings.oidc_enabled,
        oidc_provider_name=settings.oidc_provider_name,
        trash_retention_days=limits.trash_retention_days(db),
        max_image_mb=limits.max_image_mb(db),
        max_file_mb=limits.max_file_mb(db),
        file_types=limits.file_types(db),
        web_blocks_enabled=web_blocks_enabled(db),
        weather_blocks_enabled=weather_blocks_enabled(db),
        calendar_blocks_enabled=calendar_blocks_enabled(db),
        email_enabled=smtp.enabled(db),
        vapid_public_key=push.public_key(db, settings),
        captcha=captcha.public(db),
    )


def get_settings(db: Session) -> InstanceSettings:
    return InstanceSettings(
        registration_enabled=registration_enabled(db),
        web_blocks_enabled=web_blocks_enabled(db),
        weather_blocks_enabled=weather_blocks_enabled(db),
        calendar_blocks_enabled=calendar_blocks_enabled(db),
        default_storage_limit_bytes=storage.default_limit(db),
        trash_retention_days=limits.trash_retention_days(db),
        max_image_mb=limits.max_image_mb(db),
        max_file_mb=limits.max_file_mb(db),
        file_types=limits.file_types(db),
        session_days=limits.session_days(db),
    )


def update_settings(db: Session, update: InstanceSettingsUpdate) -> InstanceSettings:
    if update.registration_enabled is not None:
        db.merge(Setting(key=_REGISTRATION, value="true" if update.registration_enabled else "false"))
    if update.web_blocks_enabled is not None:
        db.merge(Setting(key=_WEB_BLOCKS, value="true" if update.web_blocks_enabled else "false"))
    if update.weather_blocks_enabled is not None:
        db.merge(Setting(key=_WEATHER_BLOCKS, value="true" if update.weather_blocks_enabled else "false"))
    if update.calendar_blocks_enabled is not None:
        db.merge(Setting(key=_CALENDAR_BLOCKS, value="true" if update.calendar_blocks_enabled else "false"))
    if "default_storage_limit_bytes" in update.model_fields_set:
        storage.set_default_limit(db, update.default_storage_limit_bytes)
    if update.file_types is not None:
        limits.set_file_types(db, update.file_types)
    for key in (limits.TRASH_RETENTION_DAYS, limits.MAX_IMAGE_MB, limits.MAX_FILE_MB, limits.SESSION_DAYS):
        value = getattr(update, key)
        if value is not None:
            limits.set_value(db, key, value)
    db.commit()
    return get_settings(db)


def status(settings: Settings, db: Session) -> InstanceStatus:
    return InstanceStatus(
        version=VERSION,
        oidc_enabled=settings.oidc_enabled,
        password_login_enabled=settings.password_login_enabled,
        smtp_configured=smtp.enabled(db),
        push_configured=push.public_key(db, settings) is not None,
        user_count=accounts.user_count(db),
    )
