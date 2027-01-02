from pathlib import Path

from alembic.config import Config
from sqlalchemy import Connection, MetaData, Table, create_engine, text

from alembic import command
from app.migrations import ALEMBIC_DIR


def _upgrade(connection: Connection, revision: str) -> None:
    config = Config()
    config.set_main_option("script_location", str(ALEMBIC_DIR))
    config.attributes["connection"] = connection
    command.upgrade(config, revision)


def test_blocks_from_before_the_setting_keep_their_header(tmp_path: Path) -> None:
    engine = create_engine(f"sqlite:///{tmp_path / 'app.db'}")
    with engine.begin() as connection:
        _upgrade(connection, "62db733974aa")
        blocks = Table("blocks", MetaData(), autoload_with=connection)
        # Foreign keys are not enforced on this connection, so the block needs no page or user.
        connection.execute(blocks.insert().values({c.name: 0 for c in blocks.c if not c.nullable}))
        _upgrade(connection, "head")
        assert connection.execute(text("SELECT show_header FROM blocks")).scalars().all() == [1]


def test_users_from_before_the_setting_see_every_screen(tmp_path: Path) -> None:
    engine = create_engine(f"sqlite:///{tmp_path / 'app.db'}")
    with engine.begin() as connection:
        _upgrade(connection, "62db733974aa")
        users = Table("users", MetaData(), autoload_with=connection)
        connection.execute(users.insert().values({c.name: 0 for c in users.c if not c.nullable}))
        _upgrade(connection, "head")
        row = connection.execute(text("SELECT start_screen, hidden_screens FROM users")).one()
        assert tuple(row) == ("last", "[]")
