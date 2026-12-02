"""Safe passive diagnostics: synthetic provider responses, no paid probes."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import json

import pytest
import requests
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.config import settings
from app.models.wonca import WoncaApiObservation
from app.services import wonca_api_status as health, wonca_service as service, wonca_monitoring as monitor

MOMENT = datetime(2026, 12, 1, 15, tzinfo=timezone.utc)


@pytest.fixture
def diagnostics(tmp_path, monkeypatch):
    engine = create_engine(f'sqlite:///{tmp_path / "wonca-test.db"}')
    WoncaApiObservation.__table__.create(engine)
    factory = sessionmaker(bind=engine)
    monkeypatch.setattr(health, 'SessionLocal', factory)
    monkeypatch.setattr(settings, 'WONCA_API_KEY', 'synthetic-private-key')
    monkeypatch.setattr(health, 'now', lambda: MOMENT)
    yield factory
    engine.dispose()


def response(monkeypatch, status, body):
    def post(*args, **kwargs):
        return SimpleNamespace(status_code=status, json=lambda: body)
    monkeypatch.setattr(service.http_requests, 'post', post)


@pytest.mark.parametrize('http,body,state,reason', [
    (402, {}, 'offline', 'subscription'),
    (403, {'message':'Assinatura expirada synthetic-private-key'}, 'offline', 'subscription'),
    (403, {'message':'Subscription is not active'}, 'offline', 'subscription'),
    (403, {'message':'Você não possui uma assinatura ativa'}, 'offline', 'subscription'),
    (403, {'message':'User does not have an active subscription'}, 'offline', 'subscription'),
    (429, {'message':'Insufficient credits'}, 'offline', 'subscription'),
    (401, {}, 'offline', 'authentication'), (403, {}, 'offline', 'permission'),
    (429, {}, 'degraded', 'rate_limit'), (503, {}, 'offline', 'provider'),
    (504, {}, 'offline', 'timeout'), (400, {'message':'Tracking code invalid'}, 'degraded', 'request_rejected'),
    (404, {}, 'degraded', 'request_rejected'),
    (200, {'error': {'code':'unauthenticated','message':'synthetic-private-key'}}, 'offline', 'authentication'),
    (200, [], 'offline', 'invalid_response'),
])
def test_provider_failure_is_durable_and_does_not_expose_raw_data(diagnostics, monkeypatch, http, body, state, reason):
    response(monkeypatch, http, body)
    with pytest.raises(ValueError) as exc:
        service.fetch_tracking_raw('AA123456789BR')
    assert 'synthetic-private-key' not in str(exc.value)
    with diagnostics() as db:
        snapshot = health.snapshot(db)
        assert snapshot['status'] == state and snapshot['reason'] == reason
        channel = snapshot['channels'][0]
        assert channel['channel'] == 'tracking' and channel['http_status'] == http
        assert channel['last_failure_at'] == MOMENT
        serialized = json.dumps(snapshot, default=str)
        assert 'synthetic-private-key' not in serialized and 'AA123456789BR' not in serialized


@pytest.mark.parametrize('error,reason', [(requests.Timeout('private'), 'timeout'), (requests.ConnectionError('private'), 'connection')])
def test_network_failure_has_safe_reason(diagnostics, monkeypatch, error, reason):
    def fail(*args, **kwargs): raise error
    monkeypatch.setattr(service.http_requests, 'post', fail)
    with pytest.raises(ValueError): service.fetch_tracking_raw('AA123456789BR')
    with diagnostics() as db:
        assert health.snapshot(db)['reason'] == reason


def test_success_without_events_is_online_and_recovers_its_channel_only(diagnostics, monkeypatch):
    response(monkeypatch, 402, {})
    with pytest.raises(ValueError): service.fetch_tracking_raw('AA123456789BR')
    response(monkeypatch, 200, {})
    assert monitor.call('DeleteTrackingSubscriptions', {'ids': []}) == {}
    with diagnostics() as db: assert health.snapshot(db)['status'] == 'offline'
    response(monkeypatch, 200, {'json':'{"eventos":[]}'})
    assert service.parse_tracking('AA123456789BR')[0] == []
    with diagnostics() as db:
        snapshot = health.snapshot(db)
        assert snapshot['status'] == 'online'
        track = next(c for c in snapshot['channels'] if c['channel'] == 'tracking')
        assert track['last_failure_at'] == MOMENT and track['last_success_at'] == MOMENT
        assert health.snapshot(db, moment=MOMENT + timedelta(hours=7))['status'] == 'unknown'


def test_settings_never_contacts_provider_and_missing_key_does_not_send_request(diagnostics, monkeypatch):
    def prohibited(*args, **kwargs): pytest.fail('Status must not call Wonca')
    monkeypatch.setattr(service.http_requests, 'post', prohibited)
    with diagnostics() as db: assert health.snapshot(db)['status'] == 'unknown'
    monkeypatch.setattr(settings, 'WONCA_API_KEY', '')
    with diagnostics() as db: assert health.snapshot(db)['status'] == 'not_configured'
    with pytest.raises(ValueError): service.fetch_tracking_raw('AA123456789BR')


def test_persistence_failure_does_not_break_successful_tracking(diagnostics, monkeypatch):
    def failed_session(): raise RuntimeError('private connection details')
    monkeypatch.setattr(health, 'SessionLocal', failed_session)
    response(monkeypatch, 200, {'eventos': []})
    assert service.fetch_tracking_raw('AA123456789BR') == {'eventos': []}


def test_old_observation_cannot_overwrite_recovered_state(diagnostics):
    health.observe('tracking', 'online', 'ok', 200, moment=MOMENT)
    health.observe('tracking', 'offline', 'subscription', 402, moment=MOMENT - timedelta(seconds=1))
    with diagnostics() as db:
        assert health.snapshot(db)['status'] == 'online'
        assert db.query(WoncaApiObservation).count() == 1
