from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload, selectinload
from typing import List, Optional, Literal
import uuid
from ...database import get_db
from ...models.pedido import Pedido, PedidoStatus
from ...models.pedido_reserva import PedidoItem
from ...models.pedido_tag import TagStatus
from ...models.cliente import Cliente
from ...models.usuario import Usuario
from ...models.pedido_anexo import PedidoAnexo
from ...schemas.pedido import PedidoCreate, PedidoResponse, PedidoUpdate, PedidoPage
from ...schemas.pedido_anexo import PedidoAnexoCreate, PedidoAnexoResponse
from ...dependencies import get_current_active_user, require_role
from ..validators import validate_uuid
from ...utils import generate_order_number, validate_brazilian_cep, validate_brazilian_phone
from ...services.rastreamento_sync import RastreamentoSyncService
from ...services.customer_links import validate_order_customer, inherit_order_customer
from ...models.rastreamento import Rastreamento
from ...schemas.rastreamento import RastreamentoResponse
from ...schemas.pedido_reserva import ReservaWrite, ReservaPayment, ReservaReason, ReservaCheckout, ReservaCommand, ReservaReturn, ReservaRefund, PedidoAtendimento
from ...services import order_reservations
from ...services.access_policy import orders_query
from ...services.order_archive import listing_filter

MAX_ANEXOS_POR_PEDIDO = 10
MAX_TAMANHO_BYTES = 5 * 1024 * 1024  # 5 MB
TIPOS_PERMITIDOS = {"image/jpeg", "image/png", "image/gif", "image/webp"}


def _sync_cliente_fields(db_pedido: Pedido, cliente: Cliente) -> None:
    """Fill missing snapshots; linking alone does not rewrite the shipping address."""
    if not db_pedido.cliente_nome:
        db_pedido.cliente_nome = cliente.nome
    if not db_pedido.cliente_telefone:
        db_pedido.cliente_telefone = cliente.telefone
    if not db_pedido.cliente_email:
        db_pedido.cliente_email = cliente.email
    if not db_pedido.endereco_entrega and cliente.endereco:
        db_pedido.endereco_entrega = cliente.endereco

router = APIRouter()


def _commercial_scope(query, user):
    return orders_query(query, user)


def _reservation_write(db, operation, *args):
    try:
        result = operation(db, *args)
        db.commit()
        return result
    except Exception:
        db.rollback()
        raise


@router.post('/atendimento')
def salvar_atendimento(body: PedidoAtendimento, db: Session = Depends(get_db),
                      user: Usuario = Depends(get_current_active_user)):
    from ...models.pdv import PdvSale
    from .pdv import _sale_to_response
    try:
        order = order_reservations.compose(db, body, user)
        result = {'order': order_reservations.detail(db, order),
                  'sale': _sale_to_response(db.get(PdvSale, order.sale_id)) if order.sale_id else None}
        db.commit()
        return result
    except Exception:
        db.rollback()
        raise


@router.post('/reservas', status_code=201)
def reservar_pedido(body: ReservaWrite, db: Session = Depends(get_db),
                    user: Usuario = Depends(get_current_active_user)):
    return _reservation_write(db, order_reservations.create, body, user)


@router.get('/{pedido_id}/reserva')
def consultar_reserva(pedido_id: uuid.UUID, db: Session = Depends(get_db),
                      user: Usuario = Depends(get_current_active_user)):
    return order_reservations.detail(db, pedido_id, user)


@router.put('/{pedido_id}/reserva')
def atualizar_reserva(pedido_id: uuid.UUID, body: ReservaWrite, db: Session = Depends(get_db),
                      user: Usuario = Depends(get_current_active_user)):
    return _reservation_write(db, order_reservations.update, pedido_id, body, user)


@router.post('/{pedido_id}/pagamentos')
def receber_pagamento_pedido(pedido_id: uuid.UUID, body: ReservaPayment, db: Session = Depends(get_db),
                             user: Usuario = Depends(get_current_active_user)):
    return _reservation_write(db, order_reservations.add_payment, pedido_id, body, user)


@router.post('/{pedido_id}/pagamentos/{payment_id}/estornar')
def registrar_devolucao_pagamento(pedido_id: uuid.UUID, payment_id: uuid.UUID, body: ReservaRefund,
                                  db: Session = Depends(get_db), user: Usuario = Depends(get_current_active_user)):
    return _reservation_write(db, order_reservations.reverse_payment, pedido_id, payment_id, body, user)


@router.post('/{pedido_id}/condicional')
def entregar_condicional(pedido_id: uuid.UUID, body: ReservaCommand, db: Session = Depends(get_db),
                         user: Usuario = Depends(get_current_active_user)):
    return _reservation_write(db, order_reservations.dispatch, pedido_id, body, user)


@router.post('/{pedido_id}/devolver-itens')
def devolver_condicional(pedido_id: uuid.UUID, body: ReservaReturn, db: Session = Depends(get_db),
                         user: Usuario = Depends(get_current_active_user)):
    return _reservation_write(db, order_reservations.return_items, pedido_id, body, user)


@router.post('/{pedido_id}/pagamentos/{payment_id}/estorno-previa')
def previa_devolucao_pagamento(pedido_id: uuid.UUID, payment_id: uuid.UUID, body: ReservaRefund,
                               db: Session = Depends(get_db), user: Usuario = Depends(get_current_active_user)):
    return order_reservations.refund_preview(db, pedido_id, payment_id, body, user)


@router.post('/{pedido_id}/cancelar')
def cancelar_reserva(pedido_id: uuid.UUID, body: ReservaReason, db: Session = Depends(get_db),
                     user: Usuario = Depends(get_current_active_user)):
    return _reservation_write(db, order_reservations.cancel, pedido_id, body, user)


@router.post('/{pedido_id}/checkout')
def concluir_reserva(pedido_id: uuid.UUID, body: ReservaCheckout, db: Session = Depends(get_db),
                     user: Usuario = Depends(get_current_active_user)):
    from .pdv import _sale_to_response
    try:
        sale = order_reservations.checkout(db, pedido_id, body, user)
        db.commit()
        db.refresh(sale)
        return _sale_to_response(sale)
    except Exception:
        db.rollback()
        raise


@router.get("/pagina", response_model=PedidoPage)
def listar_pagina_pedidos(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: str = Query('', max_length=200),
    status: Optional[PedidoStatus] = Query(None),
    tag_id: Optional[str] = Query(None),
    listing: Literal['current', 'archived', 'all'] = Query('current'),
    commerce_status: Optional[Literal['quote', 'reserved', 'conditional', 'returned', 'completed', 'cancelled', 'legacy']] = Query(None),
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(get_current_active_user),
):
    """Filter the complete order directory before counting and paging."""
    query = listing_filter(_commercial_scope(db.query(Pedido), current_user), listing)
    if commerce_status:
        query = query.filter(Pedido.commerce_status.is_(None) if commerce_status == 'legacy' else Pedido.commerce_status == commerce_status)
    if status:
        query = query.filter(Pedido.status == status)
    if tag_id:
        query = query.filter(Pedido.tags.any(TagStatus.id == validate_uuid(tag_id)))
    term = search.strip()
    if term:
        pattern = '%' + term.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_') + '%'
        query = query.filter(or_(
            *(column.ilike(pattern, escape='\\') for column in (
                Pedido.numero_pedido, Pedido.cliente_nome, Pedido.endereco_entrega, Pedido.codigo_rastreio,
            )),
            Pedido.reserved_items.any(or_(PedidoItem.item_name.ilike(pattern, escape='\\'),
                                           PedidoItem.item_sku.ilike(pattern, escape='\\'))),
        ))
    total = query.count()
    rows = query.options(selectinload(Pedido.tags), joinedload(Pedido.cliente),
                         selectinload(Pedido.reserved_items), joinedload(Pedido.vendedor)).order_by(
        Pedido.created_at.desc(), Pedido.id,
    ).offset((page - 1) * page_size).limit(page_size).all()
    return {'items': rows, 'total': total, 'page': page, 'page_size': page_size}

@router.get("/", response_model=List[PedidoResponse])
def listar_pedidos(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000),
    status: Optional[PedidoStatus] = Query(None),
    cidade: Optional[str] = Query(None),
    tag_id: Optional[str] = Query(None, description="Filter by tag ID"),
    listing: Literal['current', 'archived', 'all'] = Query('current'),
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(get_current_active_user)
):
    """List orders with pagination and filters"""
    query = listing_filter(_commercial_scope(db.query(Pedido).options(joinedload(Pedido.tags)), current_user), listing)

    if status:
        query = query.filter(Pedido.status == status)
    if cidade:
        # Sanitize input to prevent SQL injection
        safe_cidade = cidade.replace('%', '\\%').replace('_', '\\_').replace('\\', '\\\\')
        query = query.filter(Pedido.endereco_entrega.ilike(f"%{safe_cidade}%"))
    if tag_id:
        # Filter by tag using join
        tag_uuid = validate_uuid(tag_id)
        query = query.join(Pedido.tags).filter(TagStatus.id == tag_uuid)

    pedidos = query.options(selectinload(Pedido.reserved_items), joinedload(Pedido.vendedor)).order_by(Pedido.created_at.desc()).offset(skip).limit(limit).all()
    return pedidos

@router.post("/", response_model=PedidoResponse, status_code=status.HTTP_201_CREATED)
def criar_pedido(
    pedido: PedidoCreate,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(get_current_active_user)
):
    """Create new order"""
    # Basic validation only
    if pedido.valor_total <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Order value must be greater than zero"
        )

    # Optional phone validation
    if pedido.cliente_telefone and not validate_brazilian_phone(pedido.cliente_telefone):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid phone number format"
        )

    # Generate unique order number
    numero_pedido = generate_order_number(db)

    # Se cliente_id fornecido, valida e sincroniza campos
    cliente_obj = None
    if pedido.cliente_id:
        cliente_obj = db.query(Cliente).filter(Cliente.id == pedido.cliente_id, Cliente.ativo == True).first()
        if not cliente_obj:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cliente não encontrado.")

    # Create order
    pedido_data = pedido.dict(exclude={"tag_ids"})
    pedido_data["numero_pedido"] = numero_pedido
    pedido_data["created_by"] = current_user.id

    db_pedido = Pedido(**pedido_data)

    if not cliente_obj:
        from ...services.customer_identity import match_recipient
        matched = match_recipient(db, db_pedido.cliente_nome, db_pedido.cliente_telefone, db_pedido.cliente_email,
            address=db_pedido.endereco_entrega)
        if matched: db_pedido.cliente_id = matched.id

    if cliente_obj:
        _sync_cliente_fields(db_pedido, cliente_obj)

    db.add(db_pedido)
    db.flush()  # Get the ID without committing

    # Add tags if provided
    if pedido.tag_ids:
        tags = db.query(TagStatus).filter(TagStatus.id.in_(pedido.tag_ids), TagStatus.ativo == True).all()
        db_pedido.tags = tags

    # Sincronizar com rastreamentos se código foi fornecido
    if db_pedido.codigo_rastreio:
        rastreamento_linked = RastreamentoSyncService.sincronizar_pedido_com_rastreamento(
            db, db_pedido, current_user.id
        )
        # Sync pedido status from rastreamento's actual status
        if rastreamento_linked:
            RastreamentoSyncService.sincronizar_rastreamento_com_pedido(db, rastreamento_linked)
        elif db_pedido.status in (PedidoStatus.PENDENTE, PedidoStatus.PROCESSANDO):
            db_pedido.status = PedidoStatus.ENVIADO

    db.commit()
    db.refresh(db_pedido)
    return db_pedido

@router.get("/{pedido_id}", response_model=PedidoResponse)
def obter_pedido(
    pedido_id: str,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(get_current_active_user)
):
    """Get order by ID"""
    pedido_uuid = validate_uuid(pedido_id)
    pedido = _commercial_scope(db.query(Pedido).options(joinedload(Pedido.tags)), current_user).filter(Pedido.id == pedido_uuid).first()
    if not pedido:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found"
        )
    return pedido

@router.get("/numero/{numero_pedido}", response_model=PedidoResponse)
def obter_pedido_por_numero(
    numero_pedido: str,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(get_current_active_user)
):
    """Get order by order number"""
    pedido = _commercial_scope(db.query(Pedido).options(joinedload(Pedido.tags)), current_user).filter(Pedido.numero_pedido == numero_pedido).first()
    if not pedido:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found"
        )
    return pedido

@router.put("/{pedido_id}", response_model=PedidoResponse)
def atualizar_pedido(
    pedido_id: str,
    pedido_update: PedidoUpdate,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(get_current_active_user)
):
    """Update order"""
    pedido_uuid = validate_uuid(pedido_id)
    db_pedido = db.query(Pedido).filter(Pedido.id == pedido_uuid).with_for_update().first()
    if not db_pedido:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found"
        )

    if db_pedido.commerce_status:
        # The legacy route cannot change money, identity or cancel reservations.
        # Shipping fields/tags remain available through this existing module.
        order_reservations.authorized_order(db, pedido_uuid, current_user)
        permitted_fields = {'codigo_rastreio', 'endereco_entrega', 'tag_ids', 'status'}
        if pedido_update.model_fields_set - permitted_fields or pedido_update.status == PedidoStatus.CANCELADO:
            raise HTTPException(409, 'Use a edição do pedido reservado para alterar itens, cliente ou valores; o cancelamento precisa liberar a reserva.')

    cliente_obj = None
    # An explicit link is validated independently of name/address snapshots.
    if pedido_update.cliente_id is not None:
        cliente_obj = db.query(Cliente).filter(Cliente.id == pedido_update.cliente_id, Cliente.ativo == True).first()
        if not cliente_obj:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cliente não encontrado.")
        validate_order_customer(db, db_pedido, pedido_update.cliente_id)

    # Basic validation
    update_data = pedido_update.dict(exclude_unset=True, exclude={"tag_ids"})

    if "valor_total" in update_data and update_data["valor_total"] <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Order value must be greater than zero"
        )

    if "cliente_telefone" in update_data and update_data["cliente_telefone"] and not validate_brazilian_phone(update_data["cliente_telefone"]):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid phone number format"
        )

    # Update fields
    for field, value in update_data.items():
        setattr(db_pedido, field, value)
    if not db_pedido.cliente_id and 'cliente_id' not in update_data:
        from ...services.customer_identity import match_recipient
        matched = match_recipient(db, db_pedido.cliente_nome, db_pedido.cliente_telefone, db_pedido.cliente_email,
            address=db_pedido.endereco_entrega)
        if matched:
            validate_order_customer(db, db_pedido, matched.id)
            db_pedido.cliente_id = matched.id
            inherit_order_customer(db, db_pedido)
    if cliente_obj:
        _sync_cliente_fields(db_pedido, cliente_obj)
    if "cliente_id" in update_data:
        inherit_order_customer(db, db_pedido)

    # Update tags if provided
    if pedido_update.tag_ids is not None:
        if pedido_update.tag_ids:
            tags = db.query(TagStatus).filter(TagStatus.id.in_(pedido_update.tag_ids), TagStatus.ativo == True).all()
            db_pedido.tags = tags
        else:
            db_pedido.tags = []

    # Sincronizar com rastreamentos se código foi adicionado/alterado
    if "codigo_rastreio" in update_data and db_pedido.codigo_rastreio:
        rastreamento_linked = RastreamentoSyncService.sincronizar_pedido_com_rastreamento(
            db, db_pedido, current_user.id
        )
        # Sync pedido status from rastreamento's actual status
        if rastreamento_linked:
            RastreamentoSyncService.sincronizar_rastreamento_com_pedido(db, rastreamento_linked)
        elif db_pedido.status in (PedidoStatus.PENDENTE, PedidoStatus.PROCESSANDO):
            db_pedido.status = PedidoStatus.ENVIADO

    db.commit()
    db.refresh(db_pedido)
    return db_pedido


@router.get("/{pedido_id}/rastreamentos", response_model=List[RastreamentoResponse])
def listar_pacotes_do_pedido(
    pedido_id: str,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(get_current_active_user),
):
    pedido_uuid = validate_uuid(pedido_id)
    if not db.get(Pedido, pedido_uuid):
        raise HTTPException(404, "Pedido não encontrado.")
    return db.query(Rastreamento).filter(Rastreamento.pedido_id == pedido_uuid).order_by(
        Rastreamento.created_at.desc(), Rastreamento.id,
    ).offset(skip).limit(limit).all()

@router.delete("/{pedido_id}")
def excluir_pedido(
    pedido_id: str,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(require_role(["ADMIN", "GERENTE"]))
):
    """Delete order (admin/manager only)"""
    pedido_uuid = validate_uuid(pedido_id)
    db_pedido = db.query(Pedido).filter(Pedido.id == pedido_uuid).first()
    if not db_pedido:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found"
        )
    if db_pedido.archived_at:
        raise HTTPException(409, 'Pedidos arquivados preservam o histórico e não podem ser excluídos.')
    if db_pedido.commerce_status:
        raise HTTPException(409, 'Pedidos com reserva preservam itens e pagamentos. Cancele pelo fluxo de reserva, sem excluir o histórico.')
    
    # Check if order can be deleted (only pending orders)
    if db_pedido.status not in [PedidoStatus.PENDENTE, PedidoStatus.CANCELADO]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot delete order that is being processed or delivered"
        )
    
    db.delete(db_pedido)
    db.commit()
    return {"message": "Order deleted successfully"}

@router.get("/{pedido_id}/anexos", response_model=List[PedidoAnexoResponse])
def listar_anexos(
    pedido_id: str,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(get_current_active_user),
):
    """List all attachments for a pedido"""
    pedido_uuid = validate_uuid(pedido_id)
    pedido = db.query(Pedido).filter(Pedido.id == pedido_uuid).first()
    if not pedido:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    return db.query(PedidoAnexo).filter(PedidoAnexo.pedido_id == pedido_uuid).order_by(PedidoAnexo.created_at).all()


@router.post("/{pedido_id}/anexos", response_model=PedidoAnexoResponse, status_code=status.HTTP_201_CREATED)
def adicionar_anexo(
    pedido_id: str,
    anexo: PedidoAnexoCreate,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(get_current_active_user),
):
    """Upload an image attachment to a pedido (base64-encoded)"""
    pedido_uuid = validate_uuid(pedido_id)
    pedido = db.query(Pedido).filter(Pedido.id == pedido_uuid).first()
    if not pedido:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")

    if anexo.tipo_arquivo not in TIPOS_PERMITIDOS:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Tipo de arquivo não permitido. Use JPEG, PNG, GIF ou WebP.")

    if anexo.tamanho > MAX_TAMANHO_BYTES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Arquivo muito grande. Máximo permitido: 5 MB.")

    contagem = db.query(PedidoAnexo).filter(PedidoAnexo.pedido_id == pedido_uuid).count()
    if contagem >= MAX_ANEXOS_POR_PEDIDO:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Limite de {MAX_ANEXOS_POR_PEDIDO} anexos por pedido atingido.")

    db_anexo = PedidoAnexo(
        pedido_id=pedido_uuid,
        nome_arquivo=anexo.nome_arquivo,
        tipo_arquivo=anexo.tipo_arquivo,
        tamanho=anexo.tamanho,
        dados=anexo.dados,
        created_by=current_user.id,
    )
    db.add(db_anexo)
    pedido.anexos_count = (pedido.anexos_count or 0) + 1
    db.commit()
    db.refresh(db_anexo)
    return db_anexo


@router.delete("/{pedido_id}/anexos/{anexo_id}", status_code=status.HTTP_204_NO_CONTENT)
def remover_anexo(
    pedido_id: str,
    anexo_id: str,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(get_current_active_user),
):
    """Delete an attachment from a pedido"""
    pedido_uuid = validate_uuid(pedido_id)
    anexo_uuid = validate_uuid(anexo_id)
    db_anexo = db.query(PedidoAnexo).filter(
        PedidoAnexo.id == anexo_uuid,
        PedidoAnexo.pedido_id == pedido_uuid,
    ).first()
    if not db_anexo:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Anexo não encontrado.")
    pedido = db.query(Pedido).filter(Pedido.id == pedido_uuid).first()
    if pedido and pedido.anexos_count > 0:
        pedido.anexos_count -= 1
    db.delete(db_anexo)
    db.commit()


@router.get("/rastreamento/{codigo_rastreio}")
def verificar_rastreamento_existente(
    codigo_rastreio: str,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(get_current_active_user)
):
    """Verifica se existe rastreamento para o código fornecido"""
    rastreamento = RastreamentoSyncService.buscar_rastreamento_por_codigo(db, codigo_rastreio)

    if rastreamento:
        return {
            "exists": True,
            "rastreamento_id": str(rastreamento.id),
            "status": rastreamento.status.value,
            "pedido_associado": str(rastreamento.pedido_id) if rastreamento.pedido_id else None
        }

    return {"exists": False}
