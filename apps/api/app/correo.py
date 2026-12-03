"""Correos de la plataforma (avisos), enviados por la API de Resend.

Los correos de AUTENTICACIÓN —confirmar la cuenta, recuperar la contraseña— no
pasan por aquí: los envía Supabase Auth por SMTP con sus propias plantillas.

Reglas:

  * El correo es un AVISO, nunca la fuente de verdad. Si no hay llave
    configurada o Resend falla, la operación que lo disparó ya quedó guardada y
    sigue su curso; aquí solo se devuelve `False`.
  * Nunca lanza excepciones: se llama desde tareas en segundo plano, donde un
    error no tendría a quién avisarle.
  * En local y en las pruebas no hay llave (`RESEND_API_KEY` vacío): no se
    envía nada a nadie.
"""

import html
import logging

import httpx

from app.config import settings

log = logging.getLogger(__name__)

_RESEND_URL = "https://api.resend.com/emails"
_VERDE = "#059669"
_TINTA = "#0f172a"
_GRIS = "#64748b"


def _plantilla(titulo: str, parrafos: list[str], filas: list[tuple[str, str]], boton: tuple[str, str] | None) -> str:
    """HTML sobrio, con estilos en línea (los clientes de correo ignoran <style>).

    Todo texto que venga de un usuario llega ya escapado por quien llama.
    """
    cuerpo = "".join(
        f'<p style="margin:0 0 12px;font-size:15px;line-height:1.5;color:{_TINTA}">{p}</p>' for p in parrafos
    )
    tabla = ""
    if filas:
        celdas = "".join(
            f'<tr><td style="padding:6px 12px 6px 0;font-size:13px;color:{_GRIS};vertical-align:top;white-space:nowrap">{k}</td>'
            f'<td style="padding:6px 0;font-size:14px;color:{_TINTA};font-weight:600">{v}</td></tr>'
            for k, v in filas
        )
        tabla = (
            '<table role="presentation" cellpadding="0" cellspacing="0" '
            'style="margin:4px 0 16px;border-top:1px solid #e6ebf1;border-bottom:1px solid #e6ebf1;width:100%">'
            f"{celdas}</table>"
        )
    cta = ""
    if boton:
        texto, url = boton
        cta = (
            f'<p style="margin:8px 0 0"><a href="{url}" style="display:inline-block;background:{_VERDE};'
            'color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 20px;'
            f'border-radius:12px">{texto}</a></p>'
        )
    return (
        '<div style="background:#f4f7fa;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">'
        '<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden">'
        f'<div style="background:{_VERDE};padding:18px 24px;color:#ffffff;font-size:18px;font-weight:800">Cero Agotados</div>'
        '<div style="padding:24px">'
        f'<h1 style="margin:0 0 14px;font-size:19px;line-height:1.3;color:{_TINTA}">{titulo}</h1>'
        f"{cuerpo}{tabla}{cta}"
        "</div>"
        f'<div style="padding:14px 24px;border-top:1px solid #e6ebf1;font-size:12px;color:{_GRIS}">'
        "Cero Agotados · Marketplace farmacéutico B2B. Este es un mensaje automático."
        "</div></div></div>"
    )


def enviar(
    para: str,
    asunto: str,
    titulo: str,
    parrafos: list[str],
    filas: list[tuple[str, str]] | None = None,
    boton: tuple[str, str] | None = None,
    responder_a: str | None = None,
) -> bool:
    """Envía un correo. `True` si Resend lo aceptó. Nunca lanza.

    `parrafos` y los valores de `filas` se escapan aquí: pueden traer texto
    escrito por una farmacia (el producto, la nota) y van dentro de HTML.
    """
    if not settings.resend_api_key or not para:
        return False

    parrafos_ok = [html.escape(p) for p in parrafos]
    filas_ok = [(html.escape(k), html.escape(v)) for k, v in (filas or [])]
    texto_plano = "\n\n".join(
        [titulo, *parrafos, *(f"{k}: {v}" for k, v in (filas or [])), *([f"{boton[0]}: {boton[1]}"] if boton else [])]
    )
    cuerpo = {
        "from": settings.correo_remitente,
        "to": [para],
        "subject": asunto,
        "html": _plantilla(html.escape(titulo), parrafos_ok, filas_ok, boton),
        "text": texto_plano,
    }
    if responder_a:
        cuerpo["reply_to"] = responder_a

    try:
        r = httpx.post(
            _RESEND_URL,
            json=cuerpo,
            headers={"Authorization": f"Bearer {settings.resend_api_key}"},
            timeout=10,
        )
    except httpx.HTTPError as exc:
        log.warning("correo no enviado (%s): %s", asunto, exc.__class__.__name__)
        return False
    if r.status_code >= 400:
        log.warning("correo rechazado por Resend (%s): HTTP %s", asunto, r.status_code)
        return False
    return True
