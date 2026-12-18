import json
import uuid

import pytest

from app.services import expenses, llm_adapter


@pytest.mark.asyncio
@pytest.mark.parametrize('reference, parsed_date', [
    ('2026-12-14', '2026-12-15'), ('2026-12-31', '2027-01-01'),
])
async def test_model_date_cannot_follow_original_capture_day(monkeypatch, reference, parsed_date):
    async def complete(*args, **kwargs):
        return json.dumps({'amount': 300, 'category': 'Прочее', 'description': 'Кофе', 'date': parsed_date})
    monkeypatch.setattr(llm_adapter, 'complete', complete)

    result = await llm_adapter.parse_expense_text('Кофе 300 рублей', ['Прочее'], reference)

    assert result.amount is None
    assert result.date is None
    assert result.category_match == 'unknown'
    assert 'Кофе 300 рублей' in result.description


@pytest.mark.asyncio
@pytest.mark.parametrize('parsed_date', ['2026-12-14', '2026-12-13', '2025-12-31'])
async def test_current_and_past_model_dates_are_preserved(monkeypatch, parsed_date):
    async def complete(*args, **kwargs):
        return json.dumps({'amount': 300, 'category': 'Прочее', 'description': 'Кофе', 'date': parsed_date})
    monkeypatch.setattr(llm_adapter, 'complete', complete)

    result = await llm_adapter.parse_expense_text('Кофе 300 рублей', ['Прочее'], '2026-12-14')

    assert result.amount == 300
    assert result.date == parsed_date


@pytest.mark.parametrize('path', ['parse-and-save', 'voice'])
def test_offline_capture_rejects_later_model_day_without_losing_operation(client, accounts, monkeypatch, path):
    from datetime import datetime
    async def complete(*args, **kwargs):
        return json.dumps({'amount': 300, 'category': 'Прочее', 'description': 'Кофе', 'date': '2026-12-15'})
    async def speech(*args):
        return 'Кофе 300 рублей'
    monkeypatch.setattr(llm_adapter, 'complete', complete)
    monkeypatch.setattr(expenses, 'transcribe_audio_async', speech)
    context = {'client_operation_id': str(uuid.uuid4()), 'captured_at': '2026-12-14T23:30:00+04:00', 'timezone': 'Europe/Samara'}
    arguments = {'json': {**context, 'text': 'Кофе 300 рублей'}} if path == 'parse-and-save' else {
        'data': context, 'files': {'file': ('voice.m4a', b'fixture', 'audio/m4a')}}

    response = client.post('/api/v1/transactions/' + path, headers=accounts[0][2], **arguments)

    assert response.status_code == 201, response.text
    row = response.json().get('transaction', response.json())
    assert row['amount'] == 0
    assert row['status'] == 'pending'
    assert datetime.fromisoformat(row['transaction_date']) == datetime.fromisoformat(context['captured_at'])
    assert row['description'].endswith('Кофе 300 рублей')
