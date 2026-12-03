from typing import Annotated, Literal

from pydantic import BaseModel, Field, model_validator

from app.dinero import total_a_pagar, valor_no_aceptado
from app.schemas.catalogo import ProductoMaestro
from app.schemas.ordenes import OrdenEvento, OrdenItem

# ---------------------------------------------------------------------------
# ANONIMATO DEL PROVEEDOR (regla de negocio del fundador, 2026-08-02):
# ningún schema de este módulo expone identidad del proveedor (id, razón
# social, NIT…). Las farmacias comparan opciones anónimas por precio; el
# proveedor se referencia solo por un alias opaco ("Proveedor 3F2A").
# ---------------------------------------------------------------------------


class ProductoBusqueda(ProductoMaestro):
    """Resultado de búsqueda (f1): producto + cuántas opciones hay y desde qué precio."""

    opciones: int
    precio_desde: float


class OpcionCompara(BaseModel):
    """Una oferta anónima en la comparación (f2). Sin identidad del proveedor."""

    oferta_id: str
    proveedor_alias: str
    precio: float
    stock_disponible: int
    es_mejor_precio: bool
    diferencia_vs_mejor: float


class CompararResult(BaseModel):
    producto: ProductoMaestro
    opciones_total: int
    precio_min: float | None = None
    precio_promedio: float | None = None
    opciones: list[OpcionCompara]


class PedidoItemIn(BaseModel):
    oferta_id: str
    cantidad: Annotated[int, Field(gt=0)]


class PedidoCreate(BaseModel):
    items: Annotated[list[PedidoItemIn], Field(min_length=1)]
    notas: str | None = None
    # Sede de la farmacia para la que es el pedido. Sin ella va a la principal
    # (lo normal: la mayoria de las farmacias tiene una sola drogueria).
    sede_id: str | None = None


class OrdenCreada(BaseModel):
    """Una de las órdenes generadas por el pedido (una por proveedor, f4)."""

    orden_id: str
    codigo: str
    proveedor_alias: str
    # Transparencia post-pedido (decisión del equipo 2026-09-04): con el pedido
    # YA ENVIADO la farmacia ve la razón social del proveedor (para reclamos).
    # El anonimato aplica solo ANTES: buscar/comparar nunca la exponen.
    proveedor_nombre: str | None = None
    n_items: int
    subtotal: float


class PedidoCreadoResult(BaseModel):
    ordenes: list[OrdenCreada]
    total: float
    # A que sede quedo dirigido el pedido (para la pantalla de confirmacion).
    sede_nombre: str | None = None


class PedidoFarmacia(BaseModel):
    """Orden vista por la farmacia (f5/f6).

    Transparencia post-pedido (2026-09-04): una vez enviado el pedido, la
    farmacia ve la razón social del proveedor (para reclamar demoras). El
    UUID de la organización sigue sin exponerse jamás.
    """

    id: str
    codigo: str
    estado: str
    total: float  # total ACEPTADO (lo recalcula el proveedor)
    total_solicitado: float
    proveedor_alias: str
    proveedor_nombre: str | None = None
    created_at: str
    # Factura con la que el proveedor despachó: la farmacia la coteja contra
    # la física al recibir. No revela identidad (el alias sigue anónimo).
    factura_numero: str | None = None
    # Veredicto de recepción (Tanda 5): qué no aceptó y el comentario opcional.
    recepcion: str | None = None
    recepcion_comentario: str | None = None
    recepcion_at: str | None = None
    # Sede a la que va el pedido: copia tomada al crearlo (no cambia si la
    # sede se renombra despues). Nulas en pedidos anteriores a las sedes.
    sede_nombre: str | None = None
    sede_direccion: str | None = None
    items: list[OrdenItem] = []
    eventos: list[OrdenEvento] = []
    # Derivadas, no están en la BD (ver app/dinero.py). `total` es lo que el
    # proveedor despachó y facturó; `total_a_pagar` es lo que la farmacia paga
    # de verdad después de devolver cajas. Antes solo existía la primera, y la
    # farmacia veía como "Total a pagar" mercancía que había rechazado.
    valor_no_aceptado: float = 0.0
    total_a_pagar: float = 0.0

    @model_validator(mode="after")
    def _valorizar_devoluciones(self) -> "PedidoFarmacia":
        self.valor_no_aceptado = valor_no_aceptado(self.items)
        self.total_a_pagar = total_a_pagar(self.total, self.items)
        return self


class ItemNoAceptado(BaseModel):
    """Una línea que la farmacia no aceptó, con cuántas cajas."""

    item_id: str
    cantidad: Annotated[int, Field(gt=0)]


class RecepcionRequest(BaseModel):
    """Cierre de la recepción de un pedido despachado (Tanda 5).

    `alcance` distingue los tres desenlaces. El comentario es OPCIONAL (petición
    explícita del fundador: "no es obligatorio el comentario") y solo tiene
    sentido cuando algo no se aceptó — la RPC lo descarta en una recepción
    aceptada para no dejar texto huérfano.

    Validación espejo en tres capas (patrón estrenado con la factura): el
    frontend guía, esto rechaza con 422, y la DB tiene la última palabra con sus
    constraints y las guardas de la RPC.
    """

    alcance: Literal["aceptada", "no_aceptada_total", "no_aceptada_parcial"]
    # Solo se leen cuando el alcance es parcial.
    items: list[ItemNoAceptado] = []
    comentario: Annotated[str | None, Field(max_length=500)] = None
