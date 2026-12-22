import secrets
import re

from fastapi import FastAPI, Request
from fastapi.responses import Response
from . import models 
from .routes import admin, auth, user, rides, drivers, payments, notifications
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.httpsredirect import HTTPSRedirectMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware
from .config import settings


if settings.is_production and settings.secret_key == "dev-only-change-me":
    raise RuntimeError("SECRET_KEY must be set to a non-default value in production")
if settings.is_production and not settings.cookie_secure:
    raise RuntimeError("COOKIE_SECURE must be true in production")

app = FastAPI(title="Ride Split API")

@app.get("/")
def greeting():
    return {"message":"Good Afternoon memuna"}

app.include_router(auth.router)
app.include_router(user.router)
app.include_router(rides.router)
app.include_router(drivers.router)
app.include_router(admin.router)
app.include_router(payments.router)
app.include_router(notifications.router)

if settings.is_production and settings.trusted_host_list:
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.trusted_host_list)
if settings.is_production:
    app.add_middleware(HTTPSRedirectMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    if request.url.path in {"/docs", "/redoc"}:
        nonce = secrets.token_urlsafe(16)
        body = getattr(response, "body", None)
        if body is None and hasattr(response, "body_iterator"):
            body = b"".join([chunk async for chunk in response.body_iterator])
        if body is not None:
            nonce_attribute = f' nonce="{nonce}"'.encode()
            body = re.sub(rb"<script(?=[ >])", b"<script" + nonce_attribute, body)
            body = re.sub(rb"<style(?=[ >])", b"<style" + nonce_attribute, body)
            headers = dict(response.headers)
            headers.pop("content-length", None)
            response = Response(
                content=body,
                status_code=response.status_code,
                headers=headers,
                media_type=response.media_type,
            )
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; "
            "script-src 'self' 'nonce-" + nonce + "' https://cdn.jsdelivr.net https://cdn.redoc.ly; "
            "style-src 'self' 'nonce-" + nonce + "' https://cdn.jsdelivr.net https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com data:; "
            "img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'"
        )
    else:
        response.headers.setdefault("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'")
    if settings.is_production:
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    return response
