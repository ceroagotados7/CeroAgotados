from typing import Annotated

from fastapi import APIRouter, Query

from app.busqueda import Modo, armar_combinaciones
from app.deps import ProviderOrgId, SupabaseDep
from app.schemas.catalogo import CatalogoFacetas, Combinacion, ProductoMaestro
from app.schemas.common import ApiResponse

router = APIRouter(prefix="/catalogo", tags=["catalogo"])

_COLS = (
    "id, nombre, principio_activo, concentracion, forma_farmaceutica, presentacion, "
    "laboratorio, categoria, tipo, via_administracion, condicion_venta"
)


def _ya_ofertados(db, org_id: str) -> list[str]:
    """Productos que este proveedor ya oferta (para no ofrecérselos de nuevo)."""
    ya = (
        db.table("ofertas")
        .select("producto_maestro_id")
        .eq("organizacion_id", org_id)
        .execute()
    ).data or []
    return list({r["producto_maestro_id"] for r in ya})


@router.get("/")
def buscar_catalogo(
    org_id: ProviderOrgId,
    db: SupabaseDep,
    q: Annotated[
        str | None,
        Query(description="Texto libre: marca, principio activo, laboratorio, concentración o forma"),
    ] = None,
    categoria: Annotated[str | None, Query(description="Grupo farmacológico")] = None,
    forma_farmaceutica: Annotated[str | None, Query()] = None,
    laboratorio: Annotated[str | None, Query()] = None,
    tipo: Annotated[str | None, Query(description="Marca o Genérico")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    offset: Annotated[int, Query(ge=0)] = 0,
    incluir_ofertados: Annotated[
        bool,
        Query(description="Incluir productos que el proveedor ya oferta (para matching de carga masiva)"),
    ] = False,
    modo: Annotated[
        Modo,
        Query(description="auto separa el principio activo solo de sus combinaciones"),
    ] = "todo",
    principio: Annotated[
        str | None, Query(description="Principio activo exacto (chip de una combinación)")
    ] = None,
) -> ApiResponse[list[ProductoMaestro]]:
    """Catálogo maestro para agregar ofertas (p3): productos que el proveedor
    aún NO oferta. Con `incluir_ofertados=true` devuelve todo el maestro
    (usado por la carga masiva).

    Deliberadamente NO expone ningún dato de ofertas de otras organizaciones
    (precios, mínimos de mercado, etc.): cada proveedor fija su precio sin ver
    a la competencia — es la base de la comparación honesta del marketplace."""
    # La búsqueda vive en Postgres (rpc): ordenar por relevancia no se puede
    # expresar en PostgREST, y los ya-ofertados viajan como array en el cuerpo
    # en vez de en la URL, que con miles de ofertas se desbordaba.
    productos = (
        db.rpc(
            "buscar_catalogo",
            {
                "p_q": (q or "").strip() or None,
                "p_categoria": categoria,
                "p_forma": forma_farmaceutica,
                "p_laboratorio": laboratorio,
                "p_tipo": tipo,
                "p_excluir": [] if incluir_ofertados else _ya_ofertados(db, org_id),
                "p_limit": limit,
                "p_offset": offset,
                "p_modo": modo,
                "p_principio": principio,
            },
        ).execute()
    ).data or []

    return ApiResponse(data=[ProductoMaestro(**p) for p in productos])


@router.get("/combinaciones")
def listar_combinaciones(
    org_id: ProviderOrgId,
    db: SupabaseDep,
    q: Annotated[str | None, Query(description="El mismo texto de la búsqueda")] = None,
    categoria: Annotated[str | None, Query()] = None,
    forma_farmaceutica: Annotated[str | None, Query()] = None,
    laboratorio: Annotated[str | None, Query()] = None,
    tipo: Annotated[str | None, Query()] = None,
    incluir_ofertados: Annotated[bool, Query()] = False,
) -> ApiResponse[list[Combinacion]]:
    """Chips de una búsqueda: el principio activo solo y cada combinación.

    Lista vacía cuando no hay nada que separar (la consulta no nombra un
    principio activo, o este solo existe solo, o solo combinado)."""
    texto = (q or "").strip()
    if not texto:
        return ApiResponse(data=[])
    filas = (
        db.rpc(
            "buscar_combinaciones",
            {
                "p_q": texto,
                "p_categoria": categoria,
                "p_forma": forma_farmaceutica,
                "p_laboratorio": laboratorio,
                "p_tipo": tipo,
                "p_excluir": [] if incluir_ofertados else _ya_ofertados(db, org_id),
            },
        ).execute()
    ).data or []
    return ApiResponse(data=armar_combinaciones(filas))


@router.get("/facetas")
def listar_facetas(org_id: ProviderOrgId, db: SupabaseDep) -> ApiResponse[CatalogoFacetas]:
    """Valores disponibles para los filtros de la pantalla de agregar.

    Con un maestro de miles de productos la barra de búsqueda sola no alcanza: el
    proveedor piensa por forma farmacéutica ("tabletas"), por laboratorio ("Procaps")
    y por marca/genérico. `org_id` solo autentica que quien pregunta es un proveedor.
    """
    filas = (
        db.table("producto_maestro")
        .select("categoria, forma_farmaceutica, laboratorio, tipo")
        .eq("activo", True)
        .execute()
    ).data or []

    def valores(campo: str) -> list[str]:
        return sorted({f[campo] for f in filas if f.get(campo)})

    return ApiResponse(
        data=CatalogoFacetas(
            categorias=valores("categoria"),
            formas_farmaceuticas=valores("forma_farmaceutica"),
            laboratorios=valores("laboratorio"),
            tipos=valores("tipo"),
        )
    )
