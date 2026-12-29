import os

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.monitoring import api_failure
from app.controllers.account import router as account_router
from app.controllers.email_auth import router as email_router
from app.controllers.family_sharing import router as sharing_router
from app.controllers.reports import router as reports_router

from app.controllers.push import router as push_router

app = FastAPI(title="PulseQuire")
app.include_router(account_router)
app.include_router(push_router)
app.include_router(email_router)
app.include_router(sharing_router)
app.include_router(reports_router)


@app.exception_handler(RequestValidationError)
async def input_validation_error(_request: Request, exc: RequestValidationError):
    detail = [{"loc": error["loc"], "msg": error["msg"], "type": error["type"]} for error in exc.errors()]
    return JSONResponse({"detail": detail}, status_code=422)


@app.middleware("http")
async def local_only(request: Request, call_next):
    origin = request.headers.get("origin")
    allowed_origins = {
        "http://127.0.0.1:3000", "http://localhost:3000",
        "http://127.0.0.1:8000", "http://localhost:8000",
    }
    if os.getenv("VERCEL"):
        allowed_origins = {"https://" + host for name in ("VERCEL_URL", "VERCEL_PROJECT_PRODUCTION_URL")
                           if (host := os.getenv(name))}
    if public_origin := os.getenv("MEDIBRIDGE_WEB_ORIGIN"):
        allowed_origins = {public_origin.rstrip("/")}
    # Keep approved previous domains usable for existing sessions and links.
    allowed_origins.update(origin.strip().rstrip("/") for origin in
                           os.getenv("MEDIBRIDGE_EXTRA_ORIGINS", "").split(",") if origin.strip())
    if origin and origin not in allowed_origins:
        return JSONResponse({"detail": "Open the PulseQuire app."}, status_code=403)
    try:
        response = await call_next(request)
    except Exception:
        reference = api_failure(request, 500)
        response = JSONResponse({"detail": "Something went wrong. Try again.", "reference": reference},
                                status_code=500, headers={"X-Error-Reference": reference})
    else:
        if response.status_code >= 500:
            response.headers["X-Error-Reference"] = api_failure(request, response.status_code)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/v1/health")
def health() -> dict[str, bool]:
    return {"ok": True}
