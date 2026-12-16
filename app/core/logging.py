"""Структурированные события без входных финансовых данных."""
import json
import logging
from datetime import datetime, timezone


class JsonFormatter(logging.Formatter):
    def format(self, record):
        return json.dumps({'time': datetime.now(timezone.utc).isoformat(), 'level': record.levelname,
                           'logger': record.name, 'event': record.getMessage()}, ensure_ascii=False)


def configure_logging():
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(logging.INFO)
    for name in ('sqlalchemy.engine','httpx','httpcore'):
        logging.getLogger(name).setLevel(logging.WARNING)
    # Uvicorn включает query string, где может находиться текст поиска расходов.
    logging.getLogger('uvicorn.access').disabled = True
