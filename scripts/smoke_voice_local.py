"""Одна синтетическая русская запись через настоящий Whisper в локальном контейнере."""
import json
import re
import uuid
from datetime import datetime,timezone
from pathlib import Path
import httpx
audio=Path('artifacts/qa-speech.wav')
assert audio.exists(),'Сначала создайте синтетическую WAV-запись из фразы «Купил кофе за триста рублей»'
with httpx.Client(base_url='http://127.0.0.1:18008',timeout=180,trust_env=False) as client:
    email='voice-'+uuid.uuid4().hex+'@example.org'
    assert client.post('/api/v1/auth/register',json={'email':email,'full_name':'Synthetic voice QA','password':'Strong!123'}).status_code==201
    token=client.post('/api/v1/auth/login',data={'username':email,'password':'Strong!123'}).json()['access_token']
    client.headers['Authorization']='Bearer '+token
    owner=client.get('/api/v1/auth/me').json()['id']
    context={'owner_id':owner,'client_operation_id':str(uuid.uuid4()),'captured_at':datetime.now(timezone.utc).isoformat(),'timezone':'Europe/Samara'}
    with audio.open('rb') as stream:
        response=client.post('/api/v1/transactions/voice',data=context,files={'file':('qa-speech.wav',stream,'audio/wav')})
    assert response.status_code==201,response.text
    result=response.json()
    transcript=result['description'].removeprefix('[Сбой ИИ] ').strip()
    assert 'кофе' in transcript.lower() and re.search(r'300|триста',transcript.lower()),transcript
    assert result['source']=='voice'
    # Ключ GigaChat отсутствует. Проверяем безопасный редактируемый fallback.
    assert result['status']=='pending'
    assert result['description'].startswith('[Сбой ИИ]')
    report={'kind':'one_synthetic_russian_voice_sample','whisper':'small CPU int8','transcript':transcript,
            'voice_api_status':response.status_code,'safe_llm_fallback':True,
            'accuracy_claim':'No population accuracy estimate from a single synthetic recording'}
    Path('docs/verification/voice-smoke.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(report,ensure_ascii=False))
