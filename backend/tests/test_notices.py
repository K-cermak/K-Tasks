from pathlib import Path

from fastapi.testclient import TestClient

from app.services.notices import WEB_NOTICES_FILE


def test_notices_list_the_web_app_and_the_server_packages(client: TestClient) -> None:
    response = client.get("/third-party-notices.txt")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/plain")
    assert response.headers["cache-control"] == "no-cache"
    text = response.text
    assert text.startswith("Third-party notices for ")
    assert "== In the web app ==\n\nThe web app has not been built." in text
    server = text.split("== In the server ==", 1)[1]
    assert "\nfastapi " in server
    assert "MIT License" in server
    assert "\ntasks-backend " not in server
    assert "== Data ==\n\nWeather data by Open-Meteo.com, licensed under CC BY 4.0." in text


def test_notices_include_what_the_frontend_build_wrote(client: TestClient, static_dir: Path) -> None:
    (static_dir / WEB_NOTICES_FILE).write_text("vue 3.5.0 — MIT\nhttps://github.com/vuejs/core\n\nMIT\n")
    text = client.get("/third-party-notices.txt").text
    web = text.split("== In the web app ==", 1)[1].split("== In the server ==", 1)[0]
    assert "vue 3.5.0 — MIT" in web


def test_head_is_answered_by_the_notices_rather_than_the_app(client: TestClient) -> None:
    response = client.head("/third-party-notices.txt")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/plain")
