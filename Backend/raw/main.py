from fastapi import FastAPI, Request
from . import models
from .routes import admin, auth, user, rides, drivers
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
    response.headers.setdefault("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'")
    if settings.is_production:
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    return response
