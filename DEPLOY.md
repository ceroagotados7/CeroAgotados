# Despliegue a producción — Cero Agotados

Arquitectura: **Frontend → Vercel**, **API → Google Cloud Run**, **DB/Auth → Supabase**, **DNS → Namecheap** (`ceroagotados.com`).

## 1. Frontend (Vercel)

Proyecto `cero-agotados` (team CeroAgotados) importado de `ceroagotados7/CeroAgotados` (branch `main`). Cada push a `main` despliega producción.

- **Framework Preset:** Next.js
- **Root Directory:** `apps/web`  ← imprescindible (monorepo)
- **Variables de entorno** (Production):
  | Nombre | Valor |
  |---|---|
  | `NEXT_PUBLIC_SUPABASE_URL` | `https://skoflaryhvuesnqeczdg.supabase.co` |
  | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `sb_publishable_…` (llave publishable/anon; es pública) |
  | `NEXT_PUBLIC_API_URL` | `https://cero-agotados-api-882110538144.us-central1.run.app/v1` |

> Las `NEXT_PUBLIC_*` se incrustan en el build → si cambian, hay que re-desplegar.

## 2. API (Google Cloud Run) — ✅ EN PRODUCCIÓN

- **Cuenta GCP:** `ceroagotados7@gmail.com` · proyecto **`cero-agotados`**. La prueba gratuita terminó en oct-2026: desde el 2026-11-04 es **cuenta pagada (en COP) con pago por uso**, dentro del nivel gratuito permanente.
- **Servicio:** `cero-agotados-api` en `us-central1` · URL estable: `https://cero-agotados-api-882110538144.us-central1.run.app`.
- **Auth endurecida:** con `ENVIRONMENT=cloud` la API **solo acepta ES256/RS256 vía JWKS** (HS256 rechazado → un secreto filtrado no permite forjar tokens).

Re-deploy (desde la raíz del repo, con gcloud logueado en la cuenta del proyecto):

```bash
gcloud run deploy cero-agotados-api \
  --source apps/api \
  --region us-central1 \
  --allow-unauthenticated \
  --set-env-vars ENVIRONMENT=cloud,SUPABASE_URL=…,SUPABASE_ANON_KEY=…,SUPABASE_SERVICE_ROLE_KEY=…,ADMIN_SECRET=…
```

- Los secretos van como env de Cloud Run (NUNCA en la imagen ni en git). `SUPABASE_JWT_SECRET` no se pasa en cloud (HS256 deshabilitado).

### Control de costos (desde 2026-11-04)

- **Escala:** `--max-instances 2`, `--concurrency 40`, mínimo 0 (se apaga sin tráfico). Un redeploy los conserva.
- **Presupuesto de alertas, todo el proyecto:** COP 20.000/mes (≈ US$5), con avisos al 50/90/100 % a `ceroagotados7@gmail.com` y `manuelalejo429@gmail.com` (canal de Cloud Monitoring). Solo avisa, no corta.
- **Imágenes:** política de limpieza en Artifact Registry (`cloud-run-source-deploy`) que conserva las 3 más recientes.
- **Sin tope duro por ahora.** ⚠️ El *spend cap* nativo de Cloud Run (COP 16.000) **tumbó la API a los 30 s de crearlo** (429 *"waiting too long for an available instance"*), aunque su estado decía `CONFIGURED` y no `ENFORCED`. Se borró y la API volvió unos 3 min después. No volver a crearlo sin entender la causa.
- **Decisión (2026-11-04): solo alertas.** Si llega una alerta inesperada, cortar a mano con `gcloud billing projects unlink cero-agotados --account ceroagotados7@gmail.com`. Para reactivar, usar `gcloud billing projects link cero-agotados --billing-account 01A3EB-F11022-14FD86 --account ceroagotados7@gmail.com`. Peor caso estimado ante un ataque que sature las 2 instancias: ~COP 50.000 al día.
- **Dominio `api.ceroagotados.com` (opcional, cosmético):** requiere verificar `ceroagotados.com` en Google Search Console **con `ceroagotados7@gmail.com` logueado en el navegador**, luego `gcloud beta run domain-mappings create --service cero-agotados-api --domain api.ceroagotados.com --region us-central1` + CNAME `api → ghs.googlehosted.com` en Namecheap, y actualizar `NEXT_PUBLIC_API_URL`.

## 3. Supabase (Auth)

- **Authentication → URL Configuration:** Site URL = `https://ceroagotados.com`; Redirect URLs += `https://ceroagotados.com/**`.
- **Backups:** GitHub Action `backup-diario` (07:00 UTC) exporta todas las tablas + usuarios de Auth como artifact privado (30 días). El schema vive en `supabase/migrations/`. Al pasar a datos reales con volumen: subir a **Pro** (backups gestionados).

## 4. DNS (Namecheap → Advanced DNS)

| Type | Host | Value | Notas |
|---|---|---|---|
| A | `@` | `216.198.79.1` | raíz → Vercel |
| CNAME | `www` | `cname.vercel-dns.com.` | → Vercel |

(El CNAME `api` solo aplica si se hace el domain mapping opcional del punto 2.)

## Pre-flight (antes de datos reales de terceros)

- [ ] **Rotar llaves Supabase** (anon + service_role + DB password): las actuales pasaron por el chat → actualizar env en Vercel, Cloud Run y GitHub Secrets.
- [ ] Supabase Pro + backups gestionados (regla del CEO: primer onboarding real).
- [x] Auth ES256-solo en cloud ✓
- [x] Backup diario automatizado (Action) ✓
