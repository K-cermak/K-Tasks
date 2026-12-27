from pathlib import Path

from fastapi import APIRouter, Request
from fastapi.responses import PlainTextResponse

from app.services import notices

router = APIRouter(tags=["public"])


# At the root rather than under the API, as a plain file that people open and link to. HEAD too, or the
# app's fallback route would answer it with index.html.
@router.api_route("/third-party-notices.txt", methods=["GET", "HEAD"], include_in_schema=False)
def third_party_notices(request: Request) -> PlainTextResponse:
    static_dir: Path = request.app.state.static_dir
    return PlainTextResponse(notices.third_party_notices(static_dir), headers={"Cache-Control": "no-cache"})
