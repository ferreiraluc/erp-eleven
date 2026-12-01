"""Bag receipts reuse tickets without a sale or physical printer side effect."""
import hashlib
import io
import uuid

import pytest
from pypdf import PdfReader
from app.api.endpoints import pedidos_tickets, printing
from app.database import Base
from app.models.assistant import AssistantMessage
from app.models.assistant_whatsapp_media import WhatsAppMedia
from app.models.printing import PrintDevice, PrintJob
from app.models.pdv import PdvSale
from app.services import order_tickets
from test_order_reservations import orders, reserve, command, body, balances


@pytest.fixture
def tickets(orders):
    factory, client, *_ = orders
    client.app.include_router(pedidos_tickets.router, prefix='/api/pedidos')
    client.app.include_router(printing.router, prefix='/api/printing')
    with factory() as db:
        Base.metadata.create_all(db.get_bind(), tables=[AssistantMessage.__table__, WhatsAppMedia.__table__])
        device = PrintDevice(name='3nStar QA', token_hash=hashlib.sha256(b'synthetic-key-for-isolated-test-123').hexdigest(),
            purpose='tickets', driver='escpos_tcp', paper_width_mm=80, paper_height_mm=0, auto_receipts=True)
        db.add(device); db.commit()
    return orders


def test_pdf_has_one_continuous_page_and_separation_identification_only(tickets):
    factory, client, cid, iid, *_ = tickets
    order = reserve(client, cid, iid, 2)
    url = f"/api/pedidos/{order['id']}/reserva/ticket"
    response = client.get(url)
    assert response.status_code == 200, response.text
    pdf = PdfReader(io.BytesIO(response.content))
    text = ' '.join(pdf.pages[0].extract_text().split())
    assert len(pdf.pages) == 1
    assert round(float(pdf.pages[0].mediabox.width) * 25.4 / 72) == 80
    for expected in ('ELEVEN', 'PEDIDO SEPARADO', 'Gustavo QA', 'Lucas QA', 'Separado:', 'Piezas: 2', 'Saldo pendiente US$ 20,00'):
        assert expected in text
    with factory() as db:
        assert db.query(PdvSale).count() == db.query(PrintJob).count() == 0
    assert balances(factory, iid) == (10, 6, 4, 2, 0)


def test_confirmed_print_is_immutable_idempotent_and_compatible_with_macos(tickets):
    factory, client, cid, iid, *_ = tickets
    order = reserve(client, cid, iid)
    url = f"/api/pedidos/{order['id']}/reserva/ticket"
    payload = command(1)
    assert client.post(url, json={**payload, 'confirm': False}).status_code == 422
    first = client.post(url, json=payload)
    assert first.status_code == 200, first.text
    job_id = first.json()['job']['id']
    assert client.post(url, json=payload).json()['job']['id'] == job_id
    assert client.post(url, json=command(1)).status_code == 409
    changed = body(cid, iid, 2); changed['expected_version'] = 1
    assert client.put(f"/api/pedidos/{order['id']}/reserva", json=changed).status_code == 200
    assert client.post(url, json=payload).json()['job']['id'] == job_id
    with factory() as db:
        saved = db.get(PrintJob, uuid.UUID(job_id))
        assert saved.snapshot['items'][0]['quantity'] == 1
    headers = {'Authorization': 'Bearer synthetic-key-for-isolated-test-123'}
    claim = client.post('/api/printing/agent/claim', headers=headers,
        params={'driver': 'escpos_tcp', 'continuous_tickets': True, 'claim_key': str(uuid.uuid4())})
    assert claim.status_code == 200, claim.text
    assert claim.json()['id'] == job_id
    assert claim.json()['profile'] == 'tickets' and claim.json()['paper_mode'] == 'continuous'
    pdf = client.get(f'/api/printing/agent/jobs/{job_id}/pdf', headers=headers)
    assert hashlib.sha256(pdf.content).hexdigest() == claim.json()['sha256']
    assert client.post(f'/api/printing/agent/jobs/{job_id}/result', headers=headers, json={'status': 'uncertain'}).status_code == 200
    assert client.get(url + '/status').json()['job']['status'] == 'uncertain'
    assert client.post(url, json=command(1)).status_code == 409  # stale print preview
    assert client.post(url, json=command(2)).status_code == 200  # explicit new copy


def test_other_sellers_cannot_print_or_download_someones_order(tickets):
    factory, client, cid, iid, control, other = tickets
    order = reserve(client, cid, iid)
    control['user_id'] = other
    url = f"/api/pedidos/{order['id']}/reserva/ticket"
    assert client.get(url).status_code == 404
    assert client.get(url + '/status').status_code == 404
    assert client.post(url, json=command(1)).status_code == 404


def test_cancelled_order_pdf_is_marked_and_cannot_be_enqueued(tickets):
    factory, client, cid, iid, *_ = tickets
    order = reserve(client, cid, iid)
    url = f"/api/pedidos/{order['id']}"
    assert client.post(url + '/cancelar', json=command(1, reason='Cancelamento sintético')).status_code == 200
    assert client.post(url + '/reserva/ticket', json=command(2)).status_code == 409
    pdf = PdfReader(io.BytesIO(client.get(url + '/reserva/ticket').content))
    assert 'RESERVA CANCELADA' in pdf.pages[0].extract_text()


def test_long_description_is_wrapped_without_html_interpretation(tickets):
    factory, client, cid, iid, *_ = tickets
    order = reserve(client, cid, iid)
    data = {**order, 'items': [{**order['items'][0], 'item_name': 'Camiseta <Boss> & algodón ' * 7}]}
    pdf = PdfReader(io.BytesIO(order_tickets.render(data)))
    assert len(pdf.pages) == 1
    assert '<Boss> &' in pdf.pages[0].extract_text()


def test_conditional_ticket_tracks_handoff_returns_and_keeps_queued_snapshot(tickets):
    factory, client, cid, iid, *_ = tickets
    order = reserve(client, cid, iid, 3)
    url = f"/api/pedidos/{order['id']}"
    response = client.post(url + '/condicional', json=command(1))
    assert response.status_code == 200, response.text
    ticket = url + '/reserva/ticket'
    queued = client.post(ticket, json=command(2))
    assert queued.status_code == 200, queued.text
    returned = client.post(url + '/devolver-itens', json=command(2,
        reason='Devolução sintética de uma peça', lines=[{'line_id': order['items'][0]['id'], 'quantity': 1}]))
    assert returned.status_code == 200, returned.text
    pdf_response = client.get(ticket)
    assert 'condicional' in pdf_response.headers['content-disposition']
    pdf = PdfReader(io.BytesIO(pdf_response.content))
    text = ' '.join(pdf.pages[0].extract_text().split())
    assert len(pdf.pages) == 1
    for expected in ('ENTREGA EN CONDICIONAL', 'PENDIENTE DE RESOLUCIÓN', 'Entregado:',
                     'Devueltas: 1', 'Por resolver: 2', 'Saldo pendiente US$ 20,00', 'Comprobante de control'):
        assert expected in text
    with factory() as db:
        saved = db.get(PrintJob, uuid.UUID(queued.json()['job']['id']))
        assert saved.snapshot['items'][0]['remaining_quantity'] == 3
        assert saved.snapshot['commerce_status'] == 'conditional'
        assert db.query(PdvSale).count() == 0
    assert balances(factory, iid) == (8, 4, 4, 0, 0)


def test_quote_uses_sale_typography_without_claiming_payment_or_reservation(tickets):
    from app.services import pdv_receipt_layout
    factory, client, cid, iid, *_ = tickets
    order = reserve(client, cid, iid, mode='quote')
    response = client.get(f"/api/pedidos/{order['id']}/reserva/ticket")
    assert 'orcamento' in response.headers['content-disposition']
    page = PdfReader(io.BytesIO(response.content)).pages[0]
    text = ' '.join(page.extract_text().split())
    for expected in ('Shopping Paris - PY', 'contato@elevenparispy.com', 'PRESUPUESTO / ORÇAMENTO',
                     'Subtotal US$ 10,00', 'TOTAL US$ 10,00', 'Sin pagos registrados', 'sem reserva de estoque'):
        assert expected in text
    assert 'Saldo pendiente' not in text and 'Recibido' not in text and 'Gracias por su compra' not in text
    sold = dict(sale_id=order['id'], date=order['created_at'], width=80, height=0,
        usd_rate_gs='6000', subtotal='60000', discount='0', total='60000', payments=[],
        items=[dict(name=order['items'][0]['item_name'], quantity='1', unit='60000', total='60000', discount='0')])
    sale_page = PdfReader(io.BytesIO(pdv_receipt_layout.render(sold))).pages[0]
    def fonts(pdf):
        result = {}
        def visitor(text, cm, tm, font, size):
            if text.strip(): result[text.strip()] = (font['/BaseFont'], size)
        pdf.extract_text(visitor_text=visitor)
        return result
    sale_fonts, order_fonts = fonts(sale_page), fonts(page)
    for label in ('ELEVEN', 'Shopping Paris - PY', 'TOTAL', order['items'][0]['item_name']):
        assert sale_fonts[label] == order_fonts[label]
    assert balances(factory, iid) == (10, 6, 4, 0, 0)
    with factory() as db:
        assert db.query(PdvSale).count() == db.query(PrintJob).count() == 0


def test_order_receipt_shows_net_deposits_after_refunds_and_ignores_reversals(tickets):
    _, client, cid, iid, *_ = tickets
    data = reserve(client, cid, iid)
    data.update(paid_gs='12000', balance_gs='48000', payments=[
        dict(method='cash_brl', currency='BRL', amount_original='30', amount_gs='30000',
             remaining_original='12', remaining_gs='12000', card_fee_gs='0', refunds=[{'card_fee_gs': '0'}]),
        dict(method='cash_usd', currency='USD', amount_original='100', amount_gs='600000', reversed_at='2026-12-01'),
    ])
    rendered = order_tickets.presentation(data)
    assert rendered['payments'] == [dict(label='Efectivo R$', amount='BRL 12,00', equivalent='US$ 2,00')]
    assert rendered['payment_summary'] == [('Recibido', 'US$ 2,00'), ('Saldo pendiente', 'US$ 8,00')]
    assert rendered['change'] is None

    data.update(paid_gs='30000', balance_gs='30000', payments=[dict(
        method='card_credit_py', currency='GS', amount='31914.89', total='30000', card_fee='1914.89')])
    rendered = order_tickets.presentation(data)
    assert rendered['total'] == 'US$ 10,32'
    assert rendered['payment_summary'] == [('Recibido', 'US$ 5,32'), ('Saldo pendiente', 'US$ 5,00')]
