"""The reminder loop, an asyncio task in the app's lifespan (SPEC 10).

The app runs as exactly one process, so each reminder is looked at by one loop. Jobs are sync and
run in a thread, as every other database access does.
"""

import asyncio
import logging

from fastapi import FastAPI

from app.config import Settings
from app.db import Database
from app.services import reminders
from app.services.notify import email, push

logger = logging.getLogger(__name__)

TICK_S = 30

SENDERS: dict[str, reminders.Sender] = {"push": push.send_reminder, "email": email.send_reminder}


def send_reminders(
    db: Database, settings: Settings, senders: dict[str, reminders.Sender] | None = None
) -> None:
    with db.reader() as session:
        due = reminders.due(session)
    for key in due:
        # Each in its own transaction: one reminder that fails must not hold up the others.
        with db.writer() as session:
            try:
                reminders.fire(session, settings, key, senders or SENDERS)
            except Exception:
                logger.exception("Sending the reminder of item %s failed", key[1])


async def run(app: FastAPI) -> None:
    db: Database = app.state.db
    settings: Settings = app.state.settings
    while True:
        await asyncio.sleep(TICK_S)
        try:
            await asyncio.to_thread(send_reminders, db, settings)
        except Exception:
            logger.exception("Reminder tick failed")
