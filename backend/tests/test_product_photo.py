"""Photo drafts never write inventory; external providers are always mocked."""
import json
from types import SimpleNamespace
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.api.endpoints import product_photo as endpoint
from app.dependencies import get_current_active_user
from app.models.usuario import UsuarioRole
from app.schemas.product_photo import ProductPhotoResponse
from app.services import product_photo as service
from app.services.ocr_images import prepare_label_image
from test_inventory_ocr import picture


@pytest.fixture(autouse=True)
def reset_cache():
    service._cache.clear()
    service._requests.clear()
    yield
    service._cache.clear()
    service._requests.clear()


@pytest.fixture
def client():
    app = FastAPI()
    app.include_router(endpoint.router, prefix='/photo')
    app.dependency_overrides[get_current_active_user] = lambda: SimpleNamespace(id='operator', role=UsuarioRole.GERENTE)
    return TestClient(app)


def test_analysis_strips_unsupported_identity_and_never_accepts_stock(monkeypatch):
    calls = []
    def complete(**kwargs):
        calls.append(kwargs)
        return json.dumps({'name': 'Camiseta azul', 'brand': 'Guess', 'brand_evidence': '',
                           'size': 'M', 'size_evidence': 'M', 'single_product': True,
                           'quantity': 900, 'barcode': '12345', 'cost_price': 2})
    monkeypatch.setattr(service, 'complete_vision', complete)
    result = service.analyze(prepare_label_image(picture()))
    assert result.name == 'Camiseta azul' and not result.brand and result.size == 'M'
    assert not {'quantity', 'barcode', 'cost_price'}.intersection(result.model_dump())
    assert calls[0]['max_tokens'] == 650
    assert result.requires_review is True


def test_multiple_products_and_invalid_output_do_not_become_suggestions(monkeypatch):
    monkeypatch.setattr(service, 'complete_vision', lambda **kw: '{"single_product":false,"name":"Invented"}')
    assert service.analyze(prepare_label_image(picture())).name == ''
    monkeypatch.setattr(service, 'complete_vision', lambda **kw: 'not json')
    with pytest.raises(service.PhotoError, match='invalid_analysis'):
        service.analyze(prepare_label_image(picture()))


def test_permission_validation_and_confirmation_before_external_calls(client, monkeypatch):
    calls = []
    monkeypatch.setattr(service, 'edit_catalog', lambda image: calls.append(image))
    assert client.post('/photo/catalog', json={'image': picture()}).status_code == 422
    assert client.post('/photo/catalog', json={'image': picture(), 'confirmed': False}).status_code == 422
    assert client.post('/photo/analyze', json={'image': 'bad'}).status_code == 422
    client.app.dependency_overrides[get_current_active_user] = lambda: SimpleNamespace(id='seller', role=UsuarioRole.VENDEDOR)
    assert client.post('/photo/catalog', json={'image': picture(), 'confirmed': True}).status_code == 403
    assert not calls


def test_identical_photo_reuses_result_and_other_user_is_isolated(client, monkeypatch):
    calls = []
    def analyze(image):
        calls.append(image)
        return ProductPhotoResponse(name='Camisa', single_product=True)
    monkeypatch.setattr(service, 'analyze', analyze)
    for _ in range(2):
        result = client.post('/photo/analyze', json={'image': picture()})
        assert result.status_code == 200 and result.headers['cache-control'] == 'no-store'
    assert len(calls) == 1
    client.app.dependency_overrides[get_current_active_user] = lambda: SimpleNamespace(id='other', role=UsuarioRole.GERENTE)
    assert client.post('/photo/analyze', json={'image': picture()}).status_code == 200
    assert len(calls) == 2


def test_failed_or_overlapping_edit_is_not_repeated():
    image = prepare_label_image(picture())
    calls = []
    def fail(image):
        calls.append(1)
        with pytest.raises(service.PhotoError, match='in_progress'):
            service.bounded_call('user', 'catalog', image, fail)
        raise service.PhotoError('edit_uncertain')
    for _ in range(2):
        with pytest.raises(service.PhotoError, match='edit_uncertain'):
            service.bounded_call('user', 'catalog', image, fail)
    assert len(calls) == 1


def test_provider_request_is_single_high_quality_and_hides_failure(monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, 'OPENAI_API_KEY', 'test-private-secret')
    monkeypatch.setattr(settings, 'PRODUCT_PHOTO_IMAGE_MODEL', 'gpt-image-2.6-sunburst')
    monkeypatch.setattr(settings, 'PRODUCT_PHOTO_QUALITY', 'high')
    calls = []
    def post(url, **kwargs):
        calls.append(kwargs)
        raise RuntimeError('private-secret should not leak')
    monkeypatch.setattr(service.requests, 'post', post)
    with pytest.raises(service.PhotoError, match='^edit_uncertain$'):
        service.edit_catalog(prepare_label_image(picture()))
    assert len(calls) == 1
    data = calls[0]['json']
    assert data['model'] == 'gpt-image-2.6-sunburst' and data['n'] == 1 and data['quality'] == 'high'
    assert data['size'] == '1536x1536' and len(data['images']) == 1
    assert calls[0]['allow_redirects'] is False


def test_multi_reference_response_records_usage_and_sanitizes_output(monkeypatch):
    import json
    from app.config import settings
    monkeypatch.setattr(settings, 'OPENAI_API_KEY', 'unit-test-only')
    monkeypatch.setattr(settings, 'PRODUCT_PHOTO_IMAGE_MODEL', 'gpt-image-2.6-sunburst')
    monkeypatch.setattr(settings, 'PRODUCT_PHOTO_QUALITY', 'high')
    calls = []
    class Response:
        status_code = 200
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def iter_content(self, *args):
            yield json.dumps({'data': [{'b64_json': picture('JPEG').split(',', 1)[1]}],
                'usage': {'input_tokens_details': {'text_tokens': 100, 'image_tokens': 200}, 'output_tokens': 1000}}).encode()
    def post(url, **kwargs): calls.append(kwargs['json']); return Response()
    monkeypatch.setattr(service.requests, 'post', post)
    ref = prepare_label_image(picture())
    result = service.edit_catalog(ref, [ref], style='ghost', metadata={'name':'Camisa', 'cost_price':'secret'})
    assert result.estimated_cost_usd == .0321
    assert len(calls[0]['images']) == 2 and 'secret' not in calls[0]['prompt']
    assert 'Invisible mannequin' in calls[0]['prompt']
    assert result.image.startswith('data:image/jpeg;base64,')
    monkeypatch.setattr(settings, 'PRODUCT_PHOTO_IMAGE_MODEL', 'gpt-image-1-mini')
    with pytest.raises(service.PhotoError, match='edit_unavailable'): service.edit_catalog(ref)
    assert len(calls) == 1



def test_color_variants_have_separate_paid_cache_keys_and_reuse_each_result(client, monkeypatch):
    from app.schemas.product_photo import PhotoEditResponse
    calls = []
    def edit(image, **kwargs):
        calls.append(kwargs)
        return PhotoEditResponse(image=picture('JPEG'), model='test')
    monkeypatch.setattr(service, 'edit_catalog', edit)
    for color in ('', 'Preto', '', 'Preto'):
        response = client.post('/photo/catalog', json={'image': picture(), 'confirmed': True, 'target_color': color})
        assert response.status_code == 200, response.text
    assert [call['target_color'] for call in calls] == ['', 'Preto']
    assert client.post('/photo/catalog', json={'image': picture(), 'confirmed': True, 'target_color': 'X' * 51}).status_code == 422
    assert len(calls) == 2


def test_explicit_color_request_keeps_one_product_and_overrides_free_text_color_requests(monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, 'OPENAI_API_KEY', 'isolated-test-only')
    calls = []
    def post(url, **kwargs):
        calls.append(kwargs['json']); raise RuntimeError('stop before provider')
    monkeypatch.setattr(service.requests, 'post', post)
    for color in ('', 'Preto'):
        with pytest.raises(service.PhotoError):
            service.edit_catalog(prepare_label_image(picture()), target_color=color, instructions='bege e preto juntos')
    assert all(call['n'] == 1 and 'never a collage' in call['prompt'] for call in calls)
    assert 'Keep the original color' in calls[0]['prompt']
    assert 'target color (JSON data): "Preto"' in calls[1]['prompt']
    assert 'If they are the same color, preserve' in calls[1]['prompt']
    assert 'Match the original product color' not in calls[1]['prompt']


def test_catalog_routes_own_color_photos_and_cache_identity(client, monkeypatch):
    from app.schemas.product_photo import PhotoEditResponse
    calls = []
    def edit(image, **options):
        calls.append((image, options)); return PhotoEditResponse(image=picture('JPEG'), model='test')
    monkeypatch.setattr(service, 'edit_catalog', edit)
    base, own, other = picture('JPEG', (201, 200)), picture('JPEG', (202, 200)), picture('JPEG', (203, 200))
    for source in (own, own, other):
        result = client.post('/photo/catalog', json={'image': base, 'confirmed': True,
            'target_color': 'Azul', 'color_references': [source]})
        assert result.status_code == 200, result.text
    assert len(calls) == 2
    assert calls[0][1]['color_reference_indexes'] == [1]
    assert calls[0][1]['references'][0].data == prepare_label_image(own).data


def test_color_prompt_uses_own_photo_shade_and_preserves_same_color(monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, 'OPENAI_API_KEY', 'isolated-test-only')
    calls = []
    def post(url, **kwargs):
        calls.append(kwargs['json']); raise RuntimeError('no network')
    monkeypatch.setattr(service.requests, 'post', post)
    image = prepare_label_image(picture())
    with pytest.raises(service.PhotoError):
        service.edit_catalog(image, [image], metadata={'color': 'Azul'}, color_reference_indexes=[1])
    prompt = calls[0]['prompt']
    assert 'target color (JSON data): "Azul"' in prompt
    assert 'DESTINATION COLOR REFERENCES: Images [2]' in prompt
    assert 'actual shade, undertone and material finish' in prompt
    assert 'If the model reference is already the same color' in prompt
    assert 'never to override the destination color' in prompt
