"""The first data of a new account: "My tasks" on an "Overview" home page (SPEC 7.8)."""

import uuid

from sqlalchemy.orm import Session

from app.i18n import t
from app.models import User
from app.services.merge import SERVER_DEVICE, Batch, server_op
from app.services.positions import key_between


def first_run(db: Session, user: User) -> None:
    """Made through the merge service like any other change, so devices pull it as usual."""
    locale = user.device_locale or "en"
    batch = Batch(db, user, SERVER_DEVICE)
    dataset, done, due = (str(uuid.uuid4()) for _ in range(3))
    page, row, column, block = (str(uuid.uuid4()) for _ in range(4))
    first = key_between(None, None)
    # The server's own copy of the Tasks template (SPEC 8.2): Done and Due with their roles, a list.
    ops: list[tuple[str, str, dict[str, object]]] = [
        (
            "dataset",
            dataset,
            {"name": t(locale, "seed.my_tasks"), "icon": "list-checks", "color": "blue", "position": first},
        ),
        (
            "property",
            done,
            {"dataset_id": dataset, "name": t(locale, "seed.done"), "type": "checkbox", "position": first},
        ),
        (
            "property",
            due,
            {
                "dataset_id": dataset,
                "name": t(locale, "seed.due"),
                "type": "date",
                "position": key_between(first, None),
            },
        ),
        # The due date shows on each row, as the client's template shows it.
        (
            "dataset",
            dataset,
            {"done_property_id": done, "due_property_id": due, "props": [{"id": due, "width": None}]},
        ),
        ("page", page, {"name": t(locale, "seed.overview"), "position": first}),
        ("row", row, {"page_id": page, "position": first}),
        ("column", column, {"row_id": row, "width": 12, "position": first}),
        (
            "block",
            block,
            {
                "page_id": page,
                "column_id": column,
                "position": first,
                "kind": "dataset",
                "dataset_id": dataset,
                "props": [{"id": due, "width": None}],
            },
        ),
    ]
    for entity, row_id, fields in ops:
        result = server_op(batch, entity, row_id, fields)
        if result.status != "applied":
            raise RuntimeError(f"Seeding {entity} failed: {result.error or result.status}")
    user.home_page_id = page
    db.flush()
