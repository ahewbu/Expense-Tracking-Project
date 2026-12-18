"""Приёмка production-образа только на loopback тестового контейнера."""
import json
import uuid
import os
from pathlib import Path
import httpx

base=os.getenv('LOCAL_TEST_API_URL','http://127.0.0.1:18008')
if base not in ('http://127.0.0.1:18008','http://127.0.0.1:18009'):
    raise SystemExit('Only the isolated loopback container is permitted')
passed=[]
with httpx.Client(base_url=base,timeout=60,trust_env=False) as client:
    assert client.get('/health').status_code==200
    passed.append('database readiness')
    for path in ('/docs','/redoc','/openapi.json','/api/v1/docs'):
        assert client.get(path).status_code==404
    passed.append('production documentation disabled')
    assert client.get('/api/v1/auth/me').status_code==401
    passed.append('authentication required')
    email='container-'+uuid.uuid4().hex+'@example.org'
    assert client.post('/api/v1/auth/register',json={'email':email,'full_name':'Container QA','password':'Strong!123'}).status_code==201
    token=client.post('/api/v1/auth/login',data={'username':email,'password':'Strong!123'}).json()['access_token']
    client.headers['Authorization']='Bearer '+token
    parsed=client.post('/api/v1/transactions/parse-and-save',json={'text':'Кофе 100 рублей'})
    assert parsed.status_code==201, parsed.status_code
    row=parsed.json()['transaction']
    assert row['status']=='pending'
    assert client.patch('/api/v1/transactions/'+row['id'],json={'amount':'100.00','status':'confirmed'}).status_code==200
    passed.append('register login parse fallback edit confirm')
    result=client.get('/api/v1/stats/summary',params={'preset':'all'}).json()
    assert result['total']==100
    passed.append('exact analytics total')
    csv=client.get('/api/v1/transactions/export')
    assert csv.status_code==200 and '100.00' in csv.text
    passed.append('CSV export')
    assert client.post('/api/v1/transactions/voice',content=b'0'*(12*1024*1024)).status_code==413
    passed.append('early upload limit')
    assert client.post('/api/v1/auth/logout').status_code==204
    assert client.get('/api/v1/auth/me').status_code==401
    passed.append('logout revokes token')
report={'target':base,'passed':passed}
Path('docs/verification/container-smoke.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(report))
