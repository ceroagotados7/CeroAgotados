"""Sedes de una farmacia: un dueño, varias droguerías."""

from typing import Annotated

from pydantic import BaseModel, Field, field_validator

# Mismos límites que las restricciones de la tabla (migración 26) y el formulario.
NOMBRE_MIN, NOMBRE_MAX = 2, 200
DIRECCION_MIN, DIRECCION_MAX = 5, 300


def _limpio(v: str) -> str:
    """Sin espacios al borde ni dobles: "  Sede   Norte " -> "Sede Norte"."""
    return " ".join(v.split())


class Sede(BaseModel):
    id: str
    # Nombre comercial: como el dueño llama a esa droguería.
    nombre: str
    # A dónde despacha el proveedor. Nula solo en farmacias antiguas.
    direccion: str | None = None
    ciudad: str | None = None
    es_principal: bool
    activo: bool


class SedeCreate(BaseModel):
    nombre: Annotated[str, Field(max_length=NOMBRE_MAX)]
    # Obligatoria al crear: una sede existe para que le entreguen ahí.
    direccion: Annotated[str, Field(max_length=DIRECCION_MAX)]
    ciudad: Annotated[str | None, Field(max_length=80)] = None

    @field_validator("nombre")
    @classmethod
    def _nombre(cls, v: str) -> str:
        v = _limpio(v)
        if len(v) < NOMBRE_MIN:
            raise ValueError("nombre_muy_corto")
        return v

    @field_validator("direccion")
    @classmethod
    def _direccion(cls, v: str) -> str:
        v = _limpio(v)
        if len(v) < DIRECCION_MIN:
            raise ValueError("direccion_muy_corta")
        return v

    @field_validator("ciudad")
    @classmethod
    def _ciudad(cls, v: str | None) -> str | None:
        return _limpio(v or "") or None


class SedeUpdate(BaseModel):
    """Edición parcial: solo cambia lo que llega."""

    nombre: Annotated[str | None, Field(max_length=NOMBRE_MAX)] = None
    direccion: Annotated[str | None, Field(max_length=DIRECCION_MAX)] = None
    ciudad: Annotated[str | None, Field(max_length=80)] = None
    activo: bool | None = None

    @field_validator("nombre")
    @classmethod
    def _nombre(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = _limpio(v)
        if len(v) < NOMBRE_MIN:
            raise ValueError("nombre_muy_corto")
        return v

    @field_validator("direccion")
    @classmethod
    def _direccion(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = _limpio(v)
        if len(v) < DIRECCION_MIN:
            raise ValueError("direccion_muy_corta")
        return v

    @field_validator("ciudad")
    @classmethod
    def _ciudad(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return _limpio(v) or None
