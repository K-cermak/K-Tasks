import asyncio
import logging
import time
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI

from app import scheduler
from app.api import admin, auth, blobs, calendar, me, notices, oidc, public, sync, tasks, weather
from app.branding import REPO_ROOT, get_branding
from app.config import Settings, load_settings
from app.db import Database
from app.errors import ErrorResponse, install_error_handlers
from app.migrations import run_migrations
from app.security import SecurityMiddleware, install_log_redaction
from app.services import blobs as blob_store
from app.services import maintenance
from app.services.calendars import CalendarClient
from app.services.captcha import CaptchaVerifier
from app.services.clock import DAY_MS
from app.services.events import EventHub
from app.services.notify import push
from app.services.oidc import OidcClient
from app.services.throttle import LoginThrottle
from app.services.weather import WeatherClient
from app.spa import install_spa
from app.version import VERSION

logger = logging.getLogger(__name__)

API_PREFIX = "/api/v1"
MAINTENANCE_INTERVAL_S = 60 * 60
DEFAULT_STATIC_DIR = REPO_ROOT / "frontend" / "dist"


def prepare_data_dir(settings: Settings) -> None:
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    (settings.data_dir / "blobs").mkdir(exist_ok=True)
    _ = settings.resolved_secret_key


def run_maintenance(app: FastAPI, *, clean_up: bool) -> None:
    db: Database = app.state.db
    settings: Settings = app.state.settings
    with db.writer() as session:
        changed = maintenance.purge_expired_trash(session)
        blob_store.clean_up(session, settings)
        if clean_up:
            maintenance.clean_up(session)
    for user_id, seq in changed.items():
        app.state.events.publish(user_id, seq)


async def _maintenance_loop(app: FastAPI) -> None:
    """Hourly trash purge and blob clean-up, and the nightly cleanup once a day (SPEC 5.7, 11)."""
    last_cleanup = float("-inf")
    while True:
        due = time.monotonic() - last_cleanup >= DAY_MS / 1000
        try:
            await asyncio.to_thread(run_maintenance, app, clean_up=due)
            if due:
                last_cleanup = time.monotonic()
        except Exception:
            logger.exception("Maintenance failed")
        await asyncio.sleep(MAINTENANCE_INTERVAL_S)


def create_app(settings: Settings | None = None, static_dir: Path | None = None) -> FastAPI:
    settings = settings or load_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
        prepare_data_dir(settings)
        db = Database(settings.database_path)
        run_migrations(db.write_engine)
        app.state.db = db
        with db.writer() as session:
            push.ensure_keys(session, settings)
        task = asyncio.create_task(_maintenance_loop(app))
        reminder_task = asyncio.create_task(scheduler.run(app))
        logger.info("Started version %s with data in %s", VERSION, settings.data_dir)
        yield
        app.state.events.close()
        task.cancel()
        reminder_task.cancel()
        db.dispose()

    app = FastAPI(
        title=get_branding().name,
        version=VERSION,
        lifespan=lifespan,
        docs_url=f"{API_PREFIX}/docs",
        redoc_url=None,
        openapi_url=f"{API_PREFIX}/openapi.json",
        responses={"default": {"model": ErrorResponse}},
        generate_unique_id_function=lambda route: route.name,
    )
    app.state.settings = settings
    app.state.throttle = LoginThrottle()
    app.state.events = EventHub()
    app.state.oidc = OidcClient(settings) if settings.oidc_enabled else None
    app.state.captcha = CaptchaVerifier(settings)
    app.state.weather = WeatherClient()
    app.state.calendars = CalendarClient(allow_private=settings.allow_private_subscription_urls)
    install_error_handlers(app)
    install_log_redaction()
    app.add_middleware(SecurityMiddleware, base_url=settings.base_url, docs_path=f"{API_PREFIX}/docs")
    for router in (
        public.router,
        auth.router,
        me.router,
        admin.router,
        sync.router,
        blobs.router,
        tasks.router,
        oidc.router,
        weather.router,
        calendar.router,
    ):
        app.include_router(router, prefix=API_PREFIX)
    app.state.static_dir = static_dir or DEFAULT_STATIC_DIR
    app.include_router(notices.router)
    install_spa(app, app.state.static_dir)
    return app
