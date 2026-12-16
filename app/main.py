import os
from fastapi import FastAPI, Request, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session
from sqlalchemy.exc import SQLAlchemyError
from app.db import get_db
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
if ENV == 'production':
    docs_url = f'{DOCS_PREFIX}/docs' if DOCS_PREFIX else None
    redoc_url = None
    openapi_url = f'{DOCS_PREFIX}/openapi.json' if DOCS_PREFIX else None
else:
    prefix = DOCS_PREFIX or ''
    docs_url = prefix + '/docs'
    redoc_url = prefix + '/redoc'
    openapi_url = prefix + '/openapi.json'

app = FastAPI(
    title="Геленджик 2007 API",
    version="0.3.0",
    docs_url=docs_url,
    redoc_url=redoc_url,
    openapi_url=openapi_url,
)

# === CORS ===
ALLOWED_ORIGINS = [value.strip() for value in os.getenv('CORS_ORIGINS', 'http://localhost:8081,http://localhost:8082').split(',') if value.strip()]
if ENV == 'production' and '*' in ALLOWED_ORIGINS:
    raise RuntimeError('Для production требуется явный список CORS_ORIGINS')

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,  # Bearer-токены, куки не нужны
    allow_methods=["*"],
    allow_headers=["*"],
)

# === Security headers (Баг 2) ===
from app.core.body_limit import BodyLimitMiddleware
app.add_middleware(BodyLimitMiddleware)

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
def health(db: Session = Depends(get_db)):
    """Проверка, что API жив."""
    try:
        db.execute(text('SELECT 1'))
    except SQLAlchemyError:
        from fastapi.responses import JSONResponse
        return JSONResponse(status_code=503, content={'status': 'unavailable'})
    return {"status": "ok", "message": "Геленджик 2007 — на связи!"}

# Только контролируемые сообщения об ошибках и технический идентификатор запроса.
import uuid
import logging
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from app.core.logging import configure_logging
configure_logging()
logger = logging.getLogger(__name__)


@app.exception_handler(IntegrityError)
async def integrity_error(request, error):
    logger.warning('database_integrity_conflict')
    return JSONResponse(status_code=409, content={'detail': 'Данные уже существуют или были изменены. Обновите список'})


@app.middleware('http')
async def request_identity(request, call_next):
    request_id = str(uuid.uuid4())
    try:
        response = await call_next(request)
    except Exception:
        logger.error('request_failed request_id=%s', request_id)
        response = JSONResponse(status_code=500, content={'detail': 'Внутренняя ошибка сервера', 'request_id': request_id})
    response.headers['X-Request-ID'] = request_id
    logger.info('request_completed method=%s path=%s status=%s request_id=%s',
                request.method, request.url.path, response.status_code, request_id)
    return response
