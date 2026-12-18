import os
import subprocess
import sys
import pytest
from app.core.rate_limiter import limiter


def test_login_rate_limit_ignores_spoofed_forwarded_header(client):
    limiter.enabled=True
    limiter.reset()
    for index in range(5):
        response=client.post('/api/v1/auth/login',data={'username':'missing@example.org','password':'Strong!123'},headers={'X-Forwarded-For':f'10.0.0.{index}'})
        assert response.status_code==401
    response=client.post('/api/v1/auth/login',data={'username':'missing@example.org','password':'Strong!123'},headers={'X-Forwarded-For':'10.9.9.9'})
    assert response.status_code==429
    assert int(response.headers['retry-after'])>0
    limiter.reset()


@pytest.mark.parametrize('path',['parse','parse-and-save'])
def test_expensive_text_methods_require_auth(client,path):
    assert client.post('/api/v1/transactions/'+path,json={'text':'Кофе 300'}).status_code==401


def test_production_requires_secret():
    environment={**os.environ,'ENV':'production'}
    environment.pop('SECRET_KEY',None)
    result=subprocess.run([sys.executable,'-c','import app.core.config'],env=environment,capture_output=True,text=True)
    assert result.returncode!=0


def test_audio_size_before_decoder(client,accounts):
    response=client.post('/api/v1/transactions/voice',headers=accounts[0][2],files={'file':('a.m4a',b'0'*(10*1024*1024+1),'audio/m4a')})
    assert response.status_code==413


def test_offline_owner_guard(client,accounts):
    response=client.post('/api/v1/transactions/parse-and-save',headers=accounts[0][2],json={'text':'Кофе 300','owner_id':str(accounts[1][0].id)})
    assert response.status_code==409


def test_security_headers_and_request_id(client):
    response=client.get('/health')
    assert response.status_code==200
    assert response.headers['x-frame-options']=='DENY'
    assert response.headers['x-content-type-options']=='nosniff'
    assert response.headers['x-request-id']


def test_oversized_body_rejected_before_parser(client):
    response=client.post('/api/v1/transactions/voice',content=b'',headers={'Content-Length':str(12*1024*1024)})
    assert response.status_code==413


def test_request_logs_exclude_financial_search_and_credentials(client,caplog):
    import logging
    with caplog.at_level(logging.INFO):
        client.get('/api/v1/transactions/?q=private-financial-marker',headers={'Authorization':'Bearer private-token-marker'})
    assert 'request_completed' in caplog.text
    assert 'private-financial-marker' not in caplog.text
    assert 'private-token-marker' not in caplog.text


@pytest.mark.asyncio
async def test_busy_asr_rejects_without_unbounded_audio_queue(monkeypatch):
    import anyio
    from fastapi import HTTPException
    from app.services import asr
    capacity=anyio.CapacityLimiter(1)
    owner=object()
    capacity.acquire_on_behalf_of_nowait(owner)
    monkeypatch.setattr(asr,'_capacity',capacity)
    try:
        with pytest.raises(HTTPException) as error:
            await asr.transcribe_audio_async(b'not-decoded')
        assert error.value.status_code==503
    finally:
        capacity.release_on_behalf_of(owner)
