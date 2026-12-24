"""Run from the project root with python -m backend.main."""
from contextlib import asynccontextmanager
from pathlib import Path
import sys
import threading
import webbrowser

from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import FileResponse, Response
from starlette.concurrency import run_in_threadpool
from starlette.middleware.trustedhost import TrustedHostMiddleware
import uvicorn

from .recognition import capabilities, process, Problem, MAX_INPUT

PAGE = Path(__file__).resolve().parents[1] / "frontend" / "PianoFlow.html"
URL = "http://127.0.0.1:8765"


@asynccontextmanager
async def lifespan(app):
    if "--open" in sys.argv:
        threading.Timer(1, webbrowser.open, args=[URL]).start()
    yield


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


@app.middleware("http")
async def local_only(request: Request, call_next):
    if request.method == "POST":
        origin = request.headers.get("origin")
        if origin != "http://" + request.headers["host"] or request.headers.get("x-pianoflow") != "1":
            return Response(status_code=403)
    result = await call_next(request)
    result.headers.update({"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
                           "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer"})
    return result


@app.get("/")
def index():
    return FileResponse(PAGE, media_type="text/html")


@app.get("/api/status")
def status():
    return capabilities()


async def receive(request, page=None):
    if request.headers.get("content-type") != "application/pdf":
        raise HTTPException(415, "Choose a PDF.")
    size = request.headers.get("content-length", "")
    if not size.isdecimal() or len(size) > 9 or not 0 < int(size) <= MAX_INPUT:
        raise HTTPException(413, "Choose a nonempty PDF up to 15 MiB.")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_INPUT:
            raise HTTPException(413, "PDF exceeds 15 MiB.")
        data.extend(chunk)
    if len(data) != int(size):
        raise HTTPException(400, "Incomplete PDF.")
    try:
        body, ext, pages = await run_in_threadpool(process, data, page)
    except Problem as exc:
        raise HTTPException(exc.status, str(exc)) from None
    except OSError:
        raise HTTPException(500, "Cannot read the temporary PDF result.") from None
    return Response(body, media_type="image/jpeg" if page else "application/octet-stream",
                    headers={"X-Score-Extension": ext, "X-Page-Count": str(pages)})


@app.post("/api/recognize")
async def recognize(request: Request):
    return await receive(request)


@app.post("/api/page/{page}")
async def preview(request: Request, page: int):
    return await receive(request, page)


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8765, access_log=False, limit_concurrency=12)

