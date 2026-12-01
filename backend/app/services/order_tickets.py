"""Bag identification receipts on the existing 80 mm ticket queue.

No sale, stock movement or payment is created here. Copies are explicit and
request-keyed, and a queued snapshot never changes after the order is edited.
"""
import hashlib
from datetime import timedelta
from decimal import Decimal

from fastapi import HTTPException
from reportlab.graphics.barcode import qr
from reportlab.graphics.shapes import Drawing
from reportlab.lib.units import mm

from ..models.assistant import utcnow
from ..models.printing import PrintJob
from . import order_reservations, pdv_receipts
from .business_time import business_datetime
from .pdv_receipt_layout import number, view as receipt_view, render_view

SOURCE = 'order_reservation'


def snapshot(db, order):
    data = order_reservations.detail(db, order)
    # Freeze receipt data only: never embed live stock, customer documents or payment references.
    return {key: data[key] for key in (
        'id', 'numero_pedido', 'commerce_status', 'commerce_version', 'cliente_nome',
        'vendedor_nome', 'created_at', 'reserved_at', 'delivered_at', 'refund_due_gs',
        'usd_rate_gs', 'subtotal_gs', 'desconto_gs', 'total_gs', 'paid_gs', 'balance_gs', 'notas',
    )} | {'width': 80, 'height': 0, 'items': [
        {key: item[key] for key in ('item_name', 'item_sku', 'item_size', 'item_color', 'quantity',
                                   'returned_quantity', 'remaining_quantity', 'location', 'unit_price_gs', 'discount_gs', 'total_gs')}
        for item in data['items']], 'payments': _payments(data)}


def _payments(data):
    """Net receipts after refunds; reversed deposits must not look like payments."""
    rows = []
    for payment in data.get('payments', []):
        total = Decimal(str(payment.get('remaining_gs', payment.get('total', payment.get('amount_gs', 0)))))
        if payment.get('reversed_at') or total <= 0:
            continue
        fee = Decimal(str(payment.get('card_fee', payment.get('card_fee_gs', 0)))) - sum(
            (Decimal(refund['card_fee_gs']) for refund in payment.get('refunds', [])), Decimal(0))
        rows.append(dict(method=payment['method'], currency=payment['currency'],
            amount=str(payment.get('remaining_original', payment.get('amount', payment.get('amount_original', 0)))),
            total=str(total), card_fee=str(fee)))
    return rows


def presentation(data):
    """Reuse the sale's item/money formatting; only document and payment semantics differ."""
    quote = data['commerce_status'] == 'quote'
    conditional = bool(data.get('delivered_at'))
    caption = 'PRESUPUESTO / ORÇAMENTO' if quote else 'ENTREGA EN CONDICIONAL' if conditional else 'PEDIDO SEPARADO'
    date = data.get('reserved_at') or data.get('created_at')
    payments = [] if quote else _payments(data)
    normalized = dict(sale_id=data['id'], date=date, width=80, height=0,
        usd_rate_gs=data['usd_rate_gs'], customer=data['cliente_nome'], seller=data['vendedor_nome'],
        subtotal=data.get('subtotal_gs', data['total_gs']), discount=data.get('desconto_gs', '0'),
        total=data['total_gs'], payments=payments,
        items=[dict(name=item['item_name'], size=item.get('item_size'), color=item.get('item_color'),
                    quantity=str(item['quantity']), unit=str(item.get('unit_price_gs', 0)),
                    total=str(item.get('total_gs', 0)), discount=str(item.get('discount_gs', 0)))
               for item in data['items']])
    result = receipt_view(normalized)
    def money(value):
        return 'US$ ' + number(Decimal(str(value)) / Decimal(str(data['usd_rate_gs'])), 2)
    def quantity(value):
        return number(value, 3).rstrip('0').rstrip(',')
    states = {'cancelled': 'RESERVA CANCELADA', 'completed': 'VENTA YA CONCLUIDA',
              'conditional': 'PENDIENTE DE RESOLUCIÓN', 'returned': 'PIEZAS DEVUELTAS'}
    details = [('Emitido: ' if quote else 'Separado: ') + business_datetime(date).strftime('%d/%m/%Y %H:%M'),
               'Piezas: ' + quantity(sum(Decimal(str(item['quantity'])) for item in data['items']))]
    if conditional:
        remaining_label = 'Conservadas' if data['commerce_status'] == 'completed' else 'Por resolver'
        details.append('Entregado: ' + business_datetime(data['delivered_at']).strftime('%d/%m/%Y %H:%M'))
        for item, formatted in zip(data['items'], result['items']):
            formatted['details'] = [f"Devueltas: {quantity(item.get('returned_quantity', 0))} · {remaining_label}: {quantity(item.get('remaining_quantity', item['quantity']))}"]
    # Older immutable print jobs did not store item prices. Never invent them.
    for item, formatted in zip(data['items'], result['items']):
        if 'unit_price_gs' not in item:
            formatted['calculation'], formatted['total'] = quantity(item['quantity']) + ' ×', ''
    fees = sum((Decimal(payment['card_fee']) for payment in payments), Decimal(0))
    summary = [] if quote else [('Recibido', money(Decimal(str(data['paid_gs'])) + fees)), ('Saldo pendiente', money(data['balance_gs']))]
    if Decimal(str(data.get('refund_due_gs', 0))) > 0:
        summary.append(('A devolver al cliente', money(data['refund_due_gs'])))
    result.update(document_title='ELEVEN - ' + caption, identity_label='Orçamento' if quote else 'Pedido',
        code=data['numero_pedido'], status=caption + (' · ' + states[data['commerce_status']] if data['commerce_status'] in states else ''),
        status_changed=True, change=None, payment_title='PAGOS / PENDIENTE',
        payment_note=('Pagos finales en el ticket de venta.' if Decimal(str(data['paid_gs'])) > 0
                      else 'Sin pagos registrados. No confirma una venta.') if not payments else None,
        payment_summary=summary, details=details, notes=data.get('notas'), code_caption='Abrir pedido en el ERP',
        footer=['Orçamento sem reserva de estoque e sem pagamento. Valores sujeitos à confirmação.' if quote
                else 'Piezas entregadas para elegir. Registre las devoluciones antes de concluir la venta.' if conditional
                else 'Reservado hasta la conclusión o cancelación del pedido.',
                'Comprobante de control. No confirma una venta ni un nuevo pago.'])
    return result


def render(data):
    # Same logo, typography, margins, item rows, dividers and totals as the sale.
    # Keep the order's QR destination so it cannot be mistaken for a sale barcode.
    code = qr.QrCodeWidget('https://elevenparispy.com/#/pedidos?pedido_id=' + data['id'])
    bounds = code.getBounds()
    size = 23*mm
    drawing = Drawing(size, size, transform=[size/(bounds[2]-bounds[0]), 0, 0, size/(bounds[3]-bounds[1]), 0, 0])
    drawing.add(code)
    return render_view(presentation(data), 80, 0, code_drawing=drawing)


def latest_job(db, order):
    return db.query(PrintJob).filter(PrintJob.source == SOURCE,
        PrintJob.snapshot['id'].as_string() == str(order.id)).order_by(PrintJob.created_at.desc(), PrintJob.id.desc()).first()


def state(db, order):
    return {'job': pdv_receipts.receipt_state(latest_job(db, order)),
            'printer': pdv_receipts.printer_info(pdv_receipts.destination(db))}


def enqueue(db, order, body, user):
    # Parent order lock serializes copies. Global request-key uniqueness remains
    # the final fence against another kind of job reusing this identity.
    existing = db.query(PrintJob).filter_by(request_key=body.request_id).first()
    if existing:
        if (existing.source != SOURCE or existing.user_id != user.id or
                (existing.snapshot or {}).get('id') != str(order.id) or
                existing.snapshot.get('commerce_version') != body.expected_version):
            raise HTTPException(409, 'Confirmação já utilizada em outro trabalho.')
        return existing
    if order.commerce_status not in ('quote', 'reserved', 'conditional'):
        raise HTTPException(409, 'O pedido não está mais separado ou em condicional. Consulte seu histórico.')
    if body.expected_version != order.commerce_version:
        raise HTTPException(409, 'O pedido mudou. Atualize os dados antes de imprimir.')
    device = pdv_receipts.destination(db, lock=True)
    if not device:
        raise HTTPException(409, 'Nenhuma impressora de tickets está ativa. Baixe o PDF ou confira as configurações.')
    if device.paper_width_mm != 80 or device.paper_height_mm != 0:
        raise HTTPException(409, 'O ticket de separação requer bobina contínua de 80 mm.')
    previous = latest_job(db, order)
    if db.query(PrintJob.id).filter(PrintJob.source == SOURCE,
            PrintJob.snapshot['id'].as_string() == str(order.id), PrintJob.status.in_(('pending', 'claimed'))).first():
        raise HTTPException(409, 'Há um ticket deste pedido na fila. Confira o estado antes de pedir outra cópia.')
    data = snapshot(db, order)
    try:
        pdf = render(data)
    except ValueError as error:
        raise HTTPException(422, str(error)) from None
    job = PrintJob(device_id=device.id, user_id=user.id, request_key=body.request_id,
                   source=SOURCE, parent_id=previous.id if previous else None,
                   snapshot=data, pdf=pdf, sha256=hashlib.sha256(pdf).hexdigest(), expires_at=utcnow()+timedelta(hours=24))
    db.add(job)
    db.flush()
    return job
