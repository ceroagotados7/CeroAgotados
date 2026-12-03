from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configuración de la API, leída de variables de entorno / .env."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # Supabase
    supabase_url: str = "http://127.0.0.1:54321"
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    # Secreto para verificar los JWT emitidos por Supabase Auth (GoTrue).
    supabase_jwt_secret: str = "super-secret-jwt-token-with-at-least-32-characters-long"

    # Secreto para endpoints de administración (patrón heredado de prontto).
    admin_secret: str = "dev-admin-secret"

    # CORS: orígenes permitidos. Dev local (3000/3001) + dominio de producción.
    # Los previews de Vercel (*.vercel.app) se permiten por regex en main.py.
    cors_origins: list[str] = [
        "http://localhost:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:3001",
        "https://ceroagotados.com",
        "https://www.ceroagotados.com",
    ]

    environment: str = "local"

    # Verificación de correo al registrarse (decisión 2026-12-02): la cuenta
    # nueva no entra hasta abrir el enlace que le llega al correo. Encendida en
    # la nube (VERIFICAR_CORREO=true); apagada en local y en las pruebas, donde
    # los correos son inventados y escribirles dañaría la reputación del dominio.
    verificar_correo: bool = False

    # Correos de la plataforma (avisos de solicitudes). Los de autenticación
    # —confirmar cuenta, recuperar contraseña— los envía Supabase por SMTP.
    # Sin llave no se envía nada y la operación sigue: el correo es un aviso,
    # nunca la fuente de verdad.
    resend_api_key: str = ""
    correo_remitente: str = "Cero Agotados <no-reply@ceroagotados.com>"
    correo_equipo: str = "ceroagotados7@gmail.com"
    # Para los enlaces dentro de los correos.
    web_url: str = "https://www.ceroagotados.com"

    # Comisión de plataforma (a3-ganancias). Simulada mientras el CEO decide
    # el modelo de monetización definitivo; el mockup usa 6%.
    comision_pct: float = 0.06


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
