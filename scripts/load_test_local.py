"""Небольшое воспроизводимое испытание только локального тестового API."""
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from datetime import datetime, timezone
from pathlib import Path
import json
import statistics
import time
import uuid
import httpx
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from app.models.models import User, Category, Transaction
from app.core.security import get_password_hash, create_access_token

def main():
    import os
    url=os.getenv('DATABASE_URL','')
    from sqlalchemy.engine import make_url
    target=make_url(url)
    if target.host!='127.0.0.1' or target.port!=55439 or target.database!='expense_ui':
        raise SystemExit('Разрешена только локальная expense_ui')
    user_id=uuid.uuid4()
    engine=create_engine(url)
    with Session(engine) as db:
        db.add(User(id=user_id,email='load-'+str(user_id)+'@example.org',full_name='Нагрузочный тест',hashed_password=get_password_hash('LocalLoad!123')))
        db.flush()
        category=Category(user_id=user_id,name='Прочее',icon='cube-outline',color='#6C5CE7')
        db.add(category);db.flush()
        db.add_all([Transaction(user_id=user_id,category_id=category.id,amount=Decimal('12.34'),source='manual',status='confirmed',description='Нагрузочная проверка',transaction_date=datetime.now(timezone.utc)) for _ in range(1000)])
        db.commit()
    token=create_access_token({'sub':str(user_id)})
    client=httpx.Client(timeout=30)
    def request(index):
        start=time.perf_counter()
        response=client.get('http://127.0.0.1:18007/api/v1/'+('transactions/?limit=30' if index%2 else 'stats/summary?preset=month'),
                           headers={'Authorization':'Bearer '+token},timeout=30)
        return response.status_code,time.perf_counter()-start
    start=time.perf_counter()
    with ThreadPoolExecutor(max_workers=8) as pool:
        results=list(pool.map(request,range(100)))
    duration=time.perf_counter()-start
    client.close()
    times=sorted(value for _,value in results)
    report={'requests':len(results),'concurrency':8,'records':1000,'successes':sum(code==200 for code,_ in results),
            'errors':sum(code!=200 for code,_ in results),'duration_seconds':round(duration,3),
            'throughput_per_second':round(len(results)/duration,2),'median_ms':round(statistics.median(times)*1000,2),
            'p95_ms':round(times[int(len(times)*.95)-1]*1000,2)}
    Path('docs/verification/load-test.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps(report))
    if report['errors']:raise SystemExit(1)

if __name__=='__main__':main()
