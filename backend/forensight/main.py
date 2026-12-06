from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from . import auth, evidence, experiments, reports
from .config import Config, MAX_UPLOAD
from .database import Database, engine_for, sessions_for


def create_app(config: Config | None = None):
    config = config or Config.from_env()
    config.data_dir.mkdir(parents=True, exist_ok=True)
    app = FastAPI(title="ForenSight", version="1.0.0")
    app.state.config = config
    app.state.sessions = sessions_for(engine_for(config.database_url))

    @app.middleware("http")
    async def request_boundary(request: Request, call_next):
        headers = request.headers
        if request.url.path.startswith("/api/") and request.method in {"POST", "PATCH", "PUT", "DELETE"}:
            origin = headers.get("origin")
            if origin or headers.get("sec-fetch-site") == "cross-site":
                try:
                    parsed = urlsplit(origin or "")
                    allowed = parsed.scheme in {"http", "https"} and parsed.netloc.lower() == headers.get("host", "").lower()
                except ValueError:
                    allowed = False
                if not allowed:
                    return JSONResponse({"detail": "Use the laboratory's own origin for this request."}, status_code=403)

            size = headers.get("content-length")
            if size and (not size.isascii() or not size.isdigit() or len(size) > 9 or int(size) > MAX_UPLOAD + 128 * 1024):
                return JSONResponse({"detail": "The request exceeds the upload limit."}, status_code=413)
            if size is None and (headers.get("content-type") or headers.get("transfer-encoding")):
                return JSONResponse({"detail": "A request body must include its content length."}, status_code=411)

        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_: Request, error: RequestValidationError):
        issues = [
            {"field": ".".join(str(part) for part in issue["loc"][1:]), "message": issue["msg"]}
            for issue in error.errors()
        ]
        return JSONResponse({"detail": "Check the values you entered.", "issues": issues}, status_code=422)

    @app.get("/api/health")
    def health(db: Database):
        db.execute(text("SELECT 1"))
        return {"status": "ok"}

    for module in (auth, experiments, evidence, reports):
        app.include_router(module.router, prefix="/api")

    if config.frontend_dir.is_dir():
        app.mount("/", StaticFiles(directory=config.frontend_dir, html=True), name="frontend")
    return app


app = create_app()
