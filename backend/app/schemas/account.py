from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.admin import CAPTCHA_TOKEN_MAX

Theme = Literal["system", "light", "dark"]
TimeFormat = Literal["24h", "12h"]
WeekStart = Literal["monday", "sunday"]
StartScreen = Literal["last", "home", "today", "upcoming", "starred"]
CrossScreen = Literal["today", "upcoming", "starred"]
LANGUAGE_TAG = r"^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$"
TIMEZONE = Field(default=None, max_length=64, description="IANA time zone name, such as Europe/Prague")
DEVICE_LOCALE = Field(
    default=None,
    max_length=16,
    pattern=LANGUAGE_TAG,
    description="The language the app picked on this device",
)


class NewAccountDevice(BaseModel):
    """What the device making a new account knows about its user (SPEC 4.2)."""

    timezone: str | None = TIMEZONE
    device_locale: str | None = DEVICE_LOCALE


class SetupRequest(NewAccountDevice):
    email: str = Field(max_length=320)
    display_name: str = Field(max_length=100)
    password: str = Field(max_length=1024)


CaptchaToken = Field(default=None, max_length=CAPTCHA_TOKEN_MAX)


class RegisterRequest(SetupRequest):
    captcha_token: str | None = CaptchaToken


class LoginRequest(BaseModel):
    email: str = Field(max_length=320)
    password: str = Field(max_length=1024)
    captcha_token: str | None = CaptchaToken


class Me(BaseModel):
    id: str
    email: str
    display_name: str
    is_admin: bool
    locale: str
    theme: Theme
    time_format: TimeFormat
    timezone: str
    week_start: WeekStart
    device_locale: str | None
    email_reminders_enabled: bool
    home_page_id: str | None
    start_screen: StartScreen
    hidden_screens: list[CrossScreen]
    new_dataset_count: bool
    new_block_header: bool
    totp_enabled: bool
    has_password: bool
    oidc_linked: bool


class ProfileUpdate(BaseModel):
    display_name: str | None = Field(default=None, max_length=100)
    # "system" follows the device's languages; otherwise a BCP 47 tag such as "pt-BR".
    locale: str | None = Field(default=None, pattern=r"^(system|[a-z]{2,3}(-[A-Za-z0-9]{2,8})*)$")
    theme: Theme | None = None
    time_format: TimeFormat | None = None
    timezone: str | None = TIMEZONE
    week_start: WeekStart | None = None
    device_locale: str | None = DEVICE_LOCALE
    email_reminders_enabled: bool | None = None
    home_page_id: str | None = Field(default=None, max_length=36, description="Sent as null to clear it")
    start_screen: StartScreen | None = None
    hidden_screens: list[CrossScreen] | None = Field(
        default=None, max_length=3, description="Left out of the side panel"
    )
    new_dataset_count: bool | None = Field(
        default=None, description="Whether new datasets show their count in the side panel"
    )
    new_block_header: bool | None = Field(default=None, description="Whether new blocks show their header")


class AccountDelete(BaseModel):
    """The password, or for an account without one, its e-mail address."""

    password: str | None = Field(default=None, max_length=1024)
    email: str | None = Field(default=None, max_length=320)


class PasswordChange(BaseModel):
    current_password: str = Field(max_length=1024)
    new_password: str = Field(max_length=1024)


class SessionInfo(BaseModel):
    id: str
    auth_method: str
    created_at: int
    last_used_at: int
    expires_at: int
    user_agent: str | None
    ip: str | None
    current: bool


class TokenRequest(BaseModel):
    token: str = Field(max_length=200)


class LinkInfo(BaseModel):
    email: str | None


class InviteAccept(TokenRequest, NewAccountDevice):
    email: str | None = Field(default=None, max_length=320)
    display_name: str = Field(max_length=100)
    password: str = Field(max_length=1024)
    captcha_token: str | None = CaptchaToken


class PasswordReset(TokenRequest):
    password: str = Field(max_length=1024)


class TotpChallenge(BaseModel):
    """The password was right; a TOTP or recovery code is still needed to sign in."""

    totp_required: Literal[True] = True
    pending_token: str


class TotpLogin(BaseModel):
    pending_token: str = Field(max_length=200)
    code: str = Field(max_length=32)


class TotpSetup(BaseModel):
    secret: str
    uri: str


class TotpCode(BaseModel):
    code: str = Field(max_length=32)


class TotpDisable(TotpCode):
    password: str = Field(max_length=1024)


class TotpStatus(BaseModel):
    enabled: bool
    recovery_codes_left: int


class RecoveryCodes(BaseModel):
    codes: list[str]


TokenScope = Literal["read", "write"]


class ApiTokenCreate(BaseModel):
    name: str = Field(max_length=100)
    scope: TokenScope
    expires_in_days: int | None = Field(default=None, ge=1, le=3650)


class ApiTokenInfo(BaseModel):
    id: str
    name: str
    prefix: str
    scope: TokenScope
    created_at: int
    last_used_at: int | None
    expires_at: int | None


class CreatedApiToken(ApiTokenInfo):
    """Includes the token itself, which is never shown again."""

    token: str


class StorageStatus(BaseModel):
    used_bytes: int
    limit_bytes: int | None = Field(description="None when unlimited")
    full: bool = Field(description="At or over the limit: no new items, images or files")


class PushKeys(BaseModel):
    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=100)


class PushSubscriptionIn(BaseModel):
    """What the browser's PushSubscription.toJSON() gives."""

    endpoint: str = Field(max_length=2000)
    keys: PushKeys


class PushEndpoint(BaseModel):
    endpoint: str = Field(max_length=2000)


class PasswordResetRequest(BaseModel):
    email: str = Field(max_length=320)
