"""Optional private original-resolution archive, independent of read-only BI sources.

Only a configured drive/folder receives UUID-named files. No public sharing links
are created. The database copy is retained until a downloaded copy matches SHA256.
"""
import hashlib
import json
import re
import time
from urllib.parse import quote, urlsplit
import requests
from ..config import settings

GRAPH = 'https://graph.microsoft.com/v1.0'
MAX_BYTES = 2 * 1024 * 1024


class MediaArchiveError(RuntimeError):
    pass


def configured():
    return bool(settings.PRODUCT_MEDIA_ONEDRIVE_CLIENT_ID and settings.PRODUCT_MEDIA_ONEDRIVE_CLIENT_SECRET
                and settings.PRODUCT_MEDIA_ONEDRIVE_DRIVE_ID and settings.PRODUCT_MEDIA_ONEDRIVE_FOLDER_ID
                and (settings.PRODUCT_MEDIA_ONEDRIVE_REFRESH_TOKEN or settings.PRODUCT_MEDIA_ONEDRIVE_TENANT not in ('common', 'consumers')))


def bounded_body(response, limit):
    body = bytearray()
    deadline = time.monotonic() + 45
    for chunk in response.iter_content(65536):
        body.extend(chunk)
        if len(body) > limit or time.monotonic() > deadline:
            raise MediaArchiveError('archive_invalid_response')
    return bytes(body)


def token():
    if not configured() or not re.fullmatch(r'[a-zA-Z0-9.-]{1,100}', settings.PRODUCT_MEDIA_ONEDRIVE_TENANT):
        raise MediaArchiveError('archive_not_configured')
    data = {'client_id': settings.PRODUCT_MEDIA_ONEDRIVE_CLIENT_ID,
            'client_secret': settings.PRODUCT_MEDIA_ONEDRIVE_CLIENT_SECRET}
    if settings.PRODUCT_MEDIA_ONEDRIVE_REFRESH_TOKEN:
        data.update(grant_type='refresh_token', refresh_token=settings.PRODUCT_MEDIA_ONEDRIVE_REFRESH_TOKEN)
    else:
        data.update(grant_type='client_credentials', scope='https://graph.microsoft.com/.default')
    with requests.post(f'https://login.microsoftonline.com/{settings.PRODUCT_MEDIA_ONEDRIVE_TENANT}/oauth2/v2.0/token',
                       data=data, timeout=(5, 20), stream=True, allow_redirects=False) as response:
        if response.status_code != 200:
            raise MediaArchiveError('archive_authentication')
        value = json.loads(bounded_body(response, 65536)).get('access_token')
        if not isinstance(value, str) or not 10 < len(value) < 16384:
            raise MediaArchiveError('archive_authentication')
        return value


def _download(drive, identity, bearer):
    url = f'{GRAPH}/drives/{quote(drive, safe="")}/items/{quote(identity, safe="")}/content'
    headers = {'Authorization': f'Bearer {bearer}'}
    for _ in range(4):
        with requests.get(url, headers=headers, timeout=(5, 25), stream=True, allow_redirects=False) as response:
            if response.status_code in (301, 302, 303, 307, 308):
                target = response.headers.get('Location', '')
                parsed = urlsplit(target)
                host = (parsed.hostname or '').lower()
                if (parsed.scheme != 'https' or parsed.username or parsed.password or parsed.port not in (None, 443)
                    or not any(host.endswith(suffix) for suffix in ('.1drv.com', '.sharepoint.com', '.sharepoint-df.com'))):
                    raise MediaArchiveError('archive_invalid_response')
                url, headers = target, {}  # Never forward Graph credentials to download hosts.
                continue
            if response.status_code != 200:
                raise MediaArchiveError('archive_unavailable')
            return bounded_body(response, MAX_BYTES)
    raise MediaArchiveError('archive_unavailable')


def download(drive, identity, sha256):
    try:
        raw = _download(drive, identity, token())
        if hashlib.sha256(raw).hexdigest() != sha256:
            raise MediaArchiveError('archive_checksum')
        return raw
    except MediaArchiveError:
        raise
    except Exception:
        raise MediaArchiveError('archive_unavailable') from None


def upload(identity, raw, sha256):
    try:
        if not raw or len(raw) > MAX_BYTES or hashlib.sha256(raw).hexdigest() != sha256:
            raise MediaArchiveError('archive_checksum')
        bearer = token()
        drive, folder = settings.PRODUCT_MEDIA_ONEDRIVE_DRIVE_ID, settings.PRODUCT_MEDIA_ONEDRIVE_FOLDER_ID
        url = f'{GRAPH}/drives/{quote(drive, safe="")}/items/{quote(folder, safe="") }:/eleven-{identity}-{sha256[:12]}.jpg:/content'
        with requests.put(url, data=raw, headers={'Authorization': f'Bearer {bearer}', 'Content-Type': 'image/jpeg'},
                          timeout=(5, 30), stream=True, allow_redirects=False) as response:
            if response.status_code not in (200, 201):
                raise MediaArchiveError('archive_unavailable')
            body = json.loads(bounded_body(response, 65536))
        remote_id = body.get('id')
        if not isinstance(remote_id, str) or not remote_id or len(remote_id) > 200 or body.get('size') != len(raw):
            raise MediaArchiveError('archive_invalid_response')
        copied = _download(drive, remote_id, bearer)
        if hashlib.sha256(copied).hexdigest() != sha256:
            raise MediaArchiveError('archive_checksum')
        return drive, remote_id
    except MediaArchiveError:
        raise
    except Exception:
        raise MediaArchiveError('archive_unavailable') from None
