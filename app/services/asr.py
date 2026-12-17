"""Распознавание коротких записей Whisper в ограниченном пуле."""
import os
import io
import threading
import anyio
from fastapi import HTTPException

_model = None
_model_lock = threading.Lock()
_capacity = anyio.CapacityLimiter(2)
_thread_capacity = anyio.CapacityLimiter(2)
MAX_DURATION_SECONDS = 60
EXPENSE_CONTEXT = (
    "Личные расходы и покупки. "
    "Продукты, одежда, обувь, техника, транспорт, "
    "лекарства, контактные линзы, рестораны, кафе, "
    "образование, развлечения, подписки. "
    "Рубли, копейки, тысячи рублей."
)


def transcription_options(profile='baseline'):
    """Одинаковые параметры для приложения и сравнительного теста."""
    if profile not in ('baseline', 'context', 'vad'):
        raise ValueError('ASR_PROFILE должен быть baseline, context или vad')
    options = dict(language='ru', beam_size=5, vad_filter=(profile == 'vad'))
    if profile == 'context':
        options['initial_prompt'] = EXPENSE_CONTEXT
    return options


def recognize(model, audio_bytes, profile='baseline'):
    """Чистый этап ASR: без LLM, БД и изменения текста."""
    segments, info = model.transcribe(
        io.BytesIO(audio_bytes), **transcription_options(profile)
    )
    if info.duration > MAX_DURATION_SECONDS:
        raise ValueError('Максимальная длительность записи — 60 секунд')
    text = ''.join(segment.text for segment in segments).strip()
    return text, info.duration



def get_whisper_model():
    global _model
    with _model_lock:
        if _model is None:
            from faster_whisper import WhisperModel
            size = os.getenv('ASR_MODEL', 'small').strip().lower()
            if size not in ('small', 'medium'):
                raise ValueError('ASR_MODEL должен быть small или medium')
            _model = WhisperModel(size, device='cpu', compute_type='int8')
    return _model


def transcribe_audio(audio_bytes):
    try:
        model = get_whisper_model()
        profile = os.getenv('ASR_PROFILE', 'baseline').strip().lower()
        text, _ = recognize(model, audio_bytes, profile)
        if not text:
            raise ValueError('Речь не обнаружена. Попробуйте ещё раз')
        if len(text) > 500:
            raise ValueError('Запись содержит слишком много текста')
        return text
    except ValueError:
        raise
    except Exception:
        raise ValueError('Не удалось распознать аудио. Проверьте формат записи') from None


async def transcribe_audio_async(audio_bytes):
    try:
        _capacity.acquire_nowait()
    except anyio.WouldBlock:
        raise HTTPException(503, 'Голосовая обработка занята. Повторите отправку позже') from None
    try:
        return await anyio.to_thread.run_sync(transcribe_audio, audio_bytes, limiter=_thread_capacity)
    finally:
        _capacity.release()
