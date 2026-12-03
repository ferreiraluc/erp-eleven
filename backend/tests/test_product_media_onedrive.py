import hashlib
import json
import pytest
from app.services import product_media_onedrive as media
from app.config import settings


class Response:
    def __init__(self, status=200, body=b'', headers=None): self.status_code,self.body,self.headers=status,body,headers or {}
    def __enter__(self): return self
    def __exit__(self,*args): pass
    def iter_content(self,*args): yield self.body


def test_verified_upload_uses_fixed_private_folder_and_strips_token_on_redirect(monkeypatch):
    raw=b'image fixture'; sha=hashlib.sha256(raw).hexdigest()
    monkeypatch.setattr(media,'token',lambda:'private-token')
    monkeypatch.setattr(settings,'PRODUCT_MEDIA_ONEDRIVE_DRIVE_ID','drive')
    monkeypatch.setattr(settings,'PRODUCT_MEDIA_ONEDRIVE_FOLDER_ID','folder')
    calls=[]
    def put(url,**kwargs):
        calls.append(('put',url,kwargs)); return Response(201,json.dumps({'id':'file','size':len(raw)}).encode())
    def get(url,**kwargs):
        calls.append(('get',url,kwargs))
        return Response(302,headers={'Location':'https://tenant.sharepoint.com/download'}) if 'graph.microsoft.com' in url else Response(body=raw)
    monkeypatch.setattr(media.requests,'put',put); monkeypatch.setattr(media.requests,'get',get)
    assert media.upload('job',raw,sha)==('drive','file')
    assert '/items/folder:/eleven-job-' in calls[0][1]
    assert calls[1][2]['headers']['Authorization']=='Bearer private-token'
    assert calls[2][2]['headers']=={} and not calls[2][2]['allow_redirects']


@pytest.mark.parametrize('target',['http://tenant.sharepoint.com/file','https://evil.test/file','https://sharepoint.com.evil.test/file','https://a:secret@tenant.sharepoint.com/file','https://tenant.sharepoint.com:444/file'])
def test_download_rejects_untrusted_redirects(monkeypatch,target):
    monkeypatch.setattr(media.requests,'get',lambda *a,**k: Response(302,headers={'Location':target}))
    with pytest.raises(media.MediaArchiveError,match='archive_invalid_response'): media._download('drive','file','token')


def test_checksum_failure_never_reports_copy_as_uploaded(monkeypatch):
    raw=b'image'; sha=hashlib.sha256(raw).hexdigest()
    monkeypatch.setattr(media,'token',lambda:'token')
    monkeypatch.setattr(media.requests,'put',lambda *a,**k: Response(201,json.dumps({'id':'file','size':len(raw)}).encode()))
    monkeypatch.setattr(media,'_download',lambda *a:b'wrong-file')
    with pytest.raises(media.MediaArchiveError,match='archive_checksum'): media.upload('job',raw,sha)
