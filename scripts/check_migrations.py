"""Приёмка миграции существующих расходов в отдельной локальной базе."""
import os
import subprocess
import sys
import uuid
from decimal import Decimal
from sqlalchemy import create_engine,text
url=os.environ['DATABASE_URL']
from sqlalchemy.engine import make_url
target=make_url(url)
if target.host!='127.0.0.1' or target.port!=55439 or target.database not in ('expense_migration_acceptance','expense_migration_acceptance_final'):
    raise SystemExit('Только изолированная база expense_migration_acceptance')
subprocess.run([sys.executable,'-m','alembic','upgrade','f6d3c6c73dc6'],check=True)
engine=create_engine(url)
user,a,b,ta,tb=[str(uuid.uuid4()) for _ in range(5)]
with engine.begin() as conn:
    conn.execute(text("INSERT INTO users (id,email,full_name,hashed_password) VALUES (CAST(:id AS uuid),'migration@example.org','Migration test','not-used-for-login')"),{'id':user})
    for identity,name in [(a,'Спорт'),(b,'спорт')]:
        conn.execute(text("INSERT INTO categories (id,user_id,name,icon,color) VALUES(CAST(:id AS uuid),CAST(:uid AS uuid),:name,'bicycle','#00B894')"),{'id':identity,'uid':user,'name':name})
    for identity,category,amount in [(ta,a,'12.34'),(tb,b,'56.78')]:
        conn.execute(text("INSERT INTO transactions (id,user_id,category_id,amount,currency,source,status,transaction_date) VALUES(CAST(:id AS uuid),CAST(:uid AS uuid),CAST(:cid AS uuid),:amount,'RUB','manual','confirmed',now())"),{'id':identity,'uid':user,'cid':category,'amount':Decimal(amount)})
    conn.execute(text("INSERT INTO transactions (id,user_id,category_id,amount,currency,source,status,transaction_date) VALUES(CAST(:id AS uuid),CAST(:uid AS uuid),CAST(:cid AS uuid),0,'RUB','manual','confirmed',now())"),{'id':str(uuid.uuid4()),'uid':user,'cid':a})
subprocess.run([sys.executable,'-m','alembic','upgrade','head'],check=True)
with engine.connect() as conn:
    assert conn.execute(text('SELECT count(*) FROM transactions')).scalar()==3
    assert conn.execute(text('SELECT sum(amount) FROM transactions')).scalar()==Decimal('69.12')
    assert conn.execute(text('SELECT count(*) FROM categories')).scalar()==1
    assert conn.execute(text('SELECT count(DISTINCT category_id) FROM transactions')).scalar()==1
    assert conn.execute(text("SELECT status FROM transactions WHERE amount=0")).scalar()=='pending'
    print('PASS: upgrade preserves 3 expenses and exact 69.12 total; duplicate categories merged; invalid confirmed expense becomes pending')
subprocess.run([sys.executable,'-m','alembic','downgrade','f6d3c6c73dc6'],check=True)
subprocess.run([sys.executable,'-m','alembic','upgrade','head'],check=True)
with engine.connect() as conn:
    assert conn.execute(text('SELECT sum(amount) FROM transactions')).scalar()==Decimal('69.12')
print('PASS: schema downgrade and re-upgrade preserve financial data')
