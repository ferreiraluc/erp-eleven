"""Passive health from actual Wonca calls. Opening settings never spends credits."""
import logging
import re
import unicodedata
from datetime import timedelta, timezone

from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from ..config import settings
from ..database import SessionLocal
from ..models.access import now
from ..models.wonca import WoncaApiObservation

log = logging.getLogger(__name__)
CHANNELS = ('tracking', 'monitoring')
REASONS = {'ok', 'subscription', 'authentication', 'permission', 'rate_limit',
           'timeout', 'connection', 'provider', 'invalid_response', 'request_rejected'}


def classify(http_status, payload=None):
    """Only inspect bounded error fields; never retain/return provider text."""
    body = payload if isinstance(payload, dict) else {}
    error = body.get('error')
    fields = error if isinstance(error, dict) else body
    code = str(fields.get('code', '')).lower()
    parts = [str(fields.get(key, ''))[:500] for key in ('code', 'message')]
    if isinstance(error, str):
        parts.append(error[:500])
    message = ''.join(c for c in unicodedata.normalize('NFKD', ' '.join(parts).lower()) if not unicodedata.combining(c))
    explicit_error = bool(error) or code in {'unauthenticated', 'permission_denied', 'resource_exhausted',
        'unavailable', 'deadline_exceeded', 'failed_precondition', 'internal'}
    if http_status is not None and 200 <= http_status < 300 and not explicit_error:
        return 'online', 'ok'
    if http_status == 402 or re.search(
        r'(assinatura|subscription|plano|plan).{0,60}(inativ|inactive|not active|expir|vencid|inadimpl|unpaid|past.due|cancel|disabled|required|necessari)|'
        r'(sem|no|nenhuma|without|nao possui|nao tem|does not have).{0,30}(assinatura|subscription|credito|credit|saldo)|'
        r'(creditos?|credits?|saldo|balance).{0,40}(insuficiente|insufficient|esgotad|exhausted)|'
        r'(insufficient|insuficiente).{0,20}(credit|saldo|balance)', message):
        return 'offline', 'subscription'
    if http_status == 401 or code == 'unauthenticated': return 'offline', 'authentication'
    if http_status == 403 or code == 'permission_denied': return 'offline', 'permission'
    if http_status == 429 or code == 'resource_exhausted': return 'degraded', 'rate_limit'
    if http_status in (408, 504) or code == 'deadline_exceeded': return 'offline', 'timeout'
    if http_status is not None and http_status >= 500 or code in ('unavailable', 'internal'):
        return 'offline', 'provider'
    # A bad/not-found tracking code is not evidence of a provider-wide outage.
    return 'degraded', 'request_rejected'


def observe(channel, status, reason, http_status=None, *, moment=None):
    if channel not in CHANNELS or status not in ('online', 'offline', 'degraded') or reason not in REASONS:
        raise ValueError('Invalid Wonca diagnostic')
    moment = moment or now()
    values = dict(channel=channel, status=status, reason=reason, http_status=http_status, checked_at=moment,
        last_success_at=moment if status == 'online' else None,
        last_failure_at=moment if status != 'online' else None)
    try:
        # Independent transaction: a rejected tracking request often rolls back
        # its business transaction, but the diagnostic must remain visible.
        with SessionLocal() as db:
            insert = pg_insert if db.bind.dialect.name == 'postgresql' else sqlite_insert
            stmt = insert(WoncaApiObservation).values(**values)
            changes = {key: getattr(stmt.excluded, key) for key in ('status', 'reason', 'http_status', 'checked_at')}
            changes['last_success_at' if status == 'online' else 'last_failure_at'] = moment
            db.execute(stmt.on_conflict_do_update(index_elements=['channel'], set_=changes,
                where=WoncaApiObservation.checked_at <= stmt.excluded.checked_at))
            db.commit()
    except Exception:
        # Diagnostics must never prevent the original operation or disclose its data.
        log.warning('[WONCA] API diagnostic could not be persisted')


def snapshot(db, *, moment=None):
    moment = moment or now()
    rows = db.query(WoncaApiObservation).all()
    def utc(value):
        return value.replace(tzinfo=timezone.utc) if value and value.tzinfo is None else value
    def item(row):
        checked = utc(row.checked_at)
        stale = checked < moment - timedelta(hours=6)
        return dict(channel=row.channel, status='unknown' if row.status == 'online' and stale else row.status,
            reason=row.reason, http_status=row.http_status, checked_at=checked,
            last_success_at=utc(row.last_success_at), last_failure_at=utc(row.last_failure_at), stale=stale)
    channels = [item(row) for row in rows if row.channel in CHANNELS]
    priority = {'offline': 3, 'degraded': 2, 'unknown': 1, 'online': 0}
    latest = max(channels, key=lambda row: (priority[row['status']], row['checked_at']), default=None)
    return dict(status='not_configured' if not settings.WONCA_API_KEY else latest['status'] if latest else 'unknown',
        reason=latest['reason'] if latest else None, checked_at=latest['checked_at'] if latest else None,
        channels=channels)
