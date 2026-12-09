import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi.errors import RateLimitExceeded

from app.api.v1.transactions import router as transactions_router
from app.api.v1.auth import router as auth_router
from app.api.v1.stats import router as stats_router
from app.api.v1.insights import router as insights_router
from app.core.rate_limiter import limiter, rate_limit_exceeded_handler

# === CORS: условная настройка в зависимости от окружения ===
ENV = os.getenv("ENV", "development")

app = FastAPI(
    title="Геленджик 2007 API",
    version="0.3.0",
    docs_url="/docs" if ENV != "production" else None,
    redoc_url="/redoc" if ENV != "production" else None,
    openapi_url="/openapi.json" if ENV != "production" else None,
)


if ENV == "production":
    # Продакшен: разрешаем прод-домен + адреса локальной разработки для тестов фронта
    ALLOWED_ORIGINS = [
        "https://expense-tracking-project-production.up.railway.app",
        "http://localhost:8081",       # Expo Web
        "http://localhost:8082",       # Expo Web (альтернативный порт)
        "http://127.0.0.1:8081",
        "http://127.0.0.1:8082",
        # Если тестируешь с телефона через Expo Go на прод-бэкенд, раскомментируй строку ниже и вставь свой локальный IP:
        "exp://192.168.101.72:8081", 
    ]
else:
    # Локальный Docker: разрешаем всё
    ALLOWED_ORIGINS = ["*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# === SECURITY HEADERS ===
@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    response.headers["Permissions-Policy"] = "geolocation=(), microphone=(self), camera=()"
    return response

# === Rate limiter ===
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, rate_limit_exceeded_handler)

# === Роутеры ===
app.include_router(auth_router, prefix="/api/v1")
app.include_router(transactions_router, prefix="/api/v1")
app.include_router(stats_router, prefix="/api/v1")
app.include_router(insights_router, prefix="/api/v1")


@app.get("/health")
def health():
    """Проверка, что API жив."""
    return {"status": "ok", "message": "Геленджик 2007 — на связи!"}