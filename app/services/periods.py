"""Единые календарные границы для истории, статистики и ИИ."""
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from fastapi import HTTPException


def get_timezone(name='UTC'):
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(422, 'Неизвестный часовой пояс')


def date_bounds(date_from=None, date_to=None, timezone_name='UTC'):
    zone = get_timezone(timezone_name)
    try:
        start = date.fromisoformat(date_from) if date_from else None
        end = date.fromisoformat(date_to) if date_to else None
        if start and end and start > end:
            raise ValueError()
        lower = datetime.combine(start, time.min, zone).astimezone(timezone.utc) if start else None
        upper = datetime.combine(end + timedelta(days=1), time.min, zone).astimezone(timezone.utc) if end else None
        return start, end, lower, upper
    except (ValueError, OverflowError):
        raise HTTPException(422, 'Некорректный диапазон дат YYYY-MM-DD')
