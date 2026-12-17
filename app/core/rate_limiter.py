from slowapi import Limiter
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from fastapi import Request
from fastapi.responses import JSONResponse
import jwt
from app.core.security import SECRET_KEY, ALGORITHM


def get_rate_limit_key(request: Request) -> str:
    """
    Ключ для rate limiting. Приоритет:
    1) если есть валидный Bearer-токен -> user_id (у каждого юзера свой лимит)
    2) иначе -> реальный IP клиента из X-Forwarded-For (для логина/регистрации)
    3) иначе -> request.client.host (fallback для локальной разработки)
    """
    # 1. Авторизованные запросы: ключ по user_id
    auth = request.headers.get("Authorization", "")
    if auth.startswith("Bearer ") and '/auth/' not in request.url.path:
        try:
            payload = jwt.decode(auth[7:], SECRET_KEY, algorithms=[ALGORITHM])
            user_id = payload.get("sub")
            if user_id:
                return f"user:{user_id}"
        except jwt.PyJWTError:
            pass  # токен битый/просрочен -> считаем по IP

    # 2. Реальный IP клиента (Railway добавляет X-Forwarded-For)
    # request.client устанавливает сервер после проверки доверенного прокси.
    # Произвольный клиентский X-Forwarded-For не участвует в вычислении ключа.

    # 3. Fallback (локально без прокси)
    return f"ip:{get_remote_address(request)}"


limiter = Limiter(key_func=get_rate_limit_key)


async def rate_limit_exceeded_handler(request: Request, exc: RateLimitExceeded):
    return JSONResponse(
        status_code=429,
        content={
            "detail": "Слишком много запросов. Попробуйте позже.",
            "retry_after": "60 секунд"
        },
        headers={"Retry-After": "60"}
    )
