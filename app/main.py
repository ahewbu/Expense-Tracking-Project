import os
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from slowapi.errors import RateLimitExceeded
from app.api.v1.transactions import router as transactions_router
from app.api.v1.auth import router as auth_router
from app.api.v1.stats import router as stats_router
from app.api.v1.insights import router as insights_router
from app.core.rate_limiter import limiter, rate_limit_exceeded_handler

# === ENV ===
ENV = os.getenv("ENV", "development")
DOCS_PREFIX = os.getenv("DOCS_PREFIX")

# === Настройка docs по окружению ===
if ENV == "production":
    if DOCS_PREFIX:
        docs_url = f"{DOCS_PREFIX}/docs"
        redoc_url = f"{DOCS_PREFIX}/redoc"
        openapi_url = f"{DOCS_PREFIX}/openapi.json"
    else:
        docs_url = redoc_url = openapi_url = None  # полное отключение
else:
    docs_url = "/docs"
    redoc_url = "/redoc"
    openapi_url = "/openapi.json"

app = FastAPI(
    title="Геленджик 2007 API",
    version="0.3.0",
    docs_url=docs_url,
    redoc_url=redoc_url,
    openapi_url=openapi_url,
)

# === CORS (без пробелов в URL!) ===
if ENV == "production":
    ALLOWED_ORIGINS = [
        "https://expense-tracking-project-production.up.railway.app",
        "http://localhost:8081",
        "http://localhost:8082",
        "http://127.0.0.1:8081",
        "http://127.0.0.1:8082",
    ]
else:
    ALLOWED_ORIGINS = ["*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,  # Bearer-токены, куки не нужны
    allow_methods=["*"],
    allow_headers=["*"],
)

# === Security headers (Баг 2) ===
@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response

# === Rate limiter ===
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, rate_limit_exceeded_handler)

# === Роутеры ===
app.include_router(auth_router, prefix="/api/v1")
app.include_router(transactions_router, prefix="/api/v1")
app.include_router(stats_router, prefix="/api/v1")
app.include_router(insights_router, prefix="/api/v1")

# === Health (без пробелов в маршруте и ключах) ===
@app.get("/health")
def health():
    """Проверка, что API жив."""
    return {"status": "ok", "message": "Геленджик 2007 — на связи!"}