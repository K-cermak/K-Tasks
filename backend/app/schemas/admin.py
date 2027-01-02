from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

# A user's quota: the instance default, unlimited, or a size in bytes.
StorageLimit = Literal["default", "unlimited"] | int


class AdminUser(BaseModel):
    id: str
    email: str
    display_name: str
    is_admin: bool
    is_active: bool
    totp_enabled: bool
    has_password: bool
    oidc_linked: bool
    created_at: int
    last_active_at: int | None
    storage_limit: StorageLimit
    storage_used_bytes: int
    storage_limit_bytes: int | None = Field(description="The limit that applies; None when unlimited")


class AdminUserUpdate(BaseModel):
    is_active: bool | None = None
    is_admin: bool | None = None
    storage_limit: Literal["default", "unlimited"] | Annotated[int, Field(ge=0)] | None = None


class InviteCreate(BaseModel):
    email: str | None = Field(default=None, max_length=320)


class CreatedLink(BaseModel):
    """A one-time link. The URL is only available in this response; the server keeps a hash."""

    id: str
    url: str
    expires_at: int
    emailed: bool = Field(default=False, description="Whether the link was also sent by e-mail")


class PendingInvite(BaseModel):
    id: str
    email: str | None
    created_by: str | None
    created_at: int
    expires_at: int


# Lower case without the dot, as the client sends it.
FileExtension = Annotated[str, StringConstraints(pattern=r"^[a-z0-9]{1,16}$")]


class InstanceSettings(BaseModel):
    registration_enabled: bool
    web_blocks_enabled: bool
    weather_blocks_enabled: bool
    calendar_blocks_enabled: bool
    default_storage_limit_bytes: int | None = Field(description="None when unlimited")
    trash_retention_days: int = Field(
        description="0 when items, datasets and pages stay in the trash until deleted by hand"
    )
    max_image_mb: int
    max_file_mb: int
    file_types: list[str]
    session_days: int


class InstanceSettingsUpdate(BaseModel):
    registration_enabled: bool | None = None
    web_blocks_enabled: bool | None = None
    weather_blocks_enabled: bool | None = None
    calendar_blocks_enabled: bool | None = None
    # Sent as null, it makes the default unlimited; left out, it stays as it is.
    default_storage_limit_bytes: Annotated[int, Field(ge=0)] | None = None
    trash_retention_days: Annotated[int, Field(ge=0, le=3650)] | None = None
    max_image_mb: Annotated[int, Field(ge=1, le=100)] | None = None
    max_file_mb: Annotated[int, Field(ge=1, le=500)] | None = None
    file_types: Annotated[list[FileExtension], Field(max_length=100)] | None = None
    session_days: Annotated[int, Field(ge=1, le=3650)] | None = None


CaptchaProvider = Literal["none", "recaptcha", "turnstile", "hcaptcha", "altcha"]
CaptchaPlacement = Literal["login", "registration", "both"]
# reCAPTCHA and hCaptcha tokens run to a few kilobytes.
CAPTCHA_TOKEN_MAX = 10_000


class CaptchaSettings(BaseModel):
    provider: CaptchaProvider
    placement: CaptchaPlacement
    site_key: str
    secret_key_set: bool = Field(description="The secret key itself is never sent back")


class CaptchaUpdate(BaseModel):
    provider: CaptchaProvider
    placement: CaptchaPlacement
    site_key: str = Field(default="", max_length=200)
    secret_key: str = Field(default="", max_length=200, description="Empty keeps the stored key")
    token: str | None = Field(
        default=None,
        max_length=CAPTCHA_TOKEN_MAX,
        description="Solved with the new keys; required when the provider or keys change",
    )


class InstanceStatus(BaseModel):
    version: str
    oidc_enabled: bool
    password_login_enabled: bool
    smtp_configured: bool
    push_configured: bool
    user_count: int


SmtpSecurity = Literal["starttls", "ssl", "none"]


class SmtpSettings(BaseModel):
    host: str
    port: int | None = Field(description="Empty uses the usual port for the security: 587, 465 or 25")
    username: str
    from_address: str
    security: SmtpSecurity
    password_set: bool = Field(description="The password itself is never sent back")


class SmtpUpdate(BaseModel):
    """An empty host and sender turn e-mail off."""

    host: str = Field(default="", max_length=255)
    port: int | None = Field(default=None, ge=1, le=65535)
    username: str = Field(default="", max_length=320)
    password: str = Field(
        default="", max_length=1024, description="Empty keeps the stored password; no user name drops it"
    )
    from_address: str = Field(default="", max_length=320)
    security: SmtpSecurity = "starttls"
