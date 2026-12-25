# Mi Buzón · Cartas de fin de año 2026

Aplicación web minimalista, gratuita y 100% Vanilla (HTML5 + CSS3 + JS modular) sobre **Cloudflare Workers con Static Assets + D1 + Turnstile + Cron Trigger**.  
Sin cuentas, sin correos, sin contraseñas y sin tabla de visitas para proteger la cuota gratuita de Cloudflare.

---

## Despliegue rápido con `wrangler`

### 1. Instalar Wrangler y autenticarse
```bash
npm install
npx wrangler login
```

### 2. Crear la base de datos D1 y pegar el `database_id`
```bash
npx wrangler d1 create mibuzon-db
```
Copia el `database_id` que imprime la terminal y reemplaza `REPLACE_WITH_D1_DATABASE_ID` en [wrangler.toml](wrangler.toml).

### 3. Ejecutar la migración del esquema
```bash
# Local (desarrollo)
npm run db:migrate:local

# Producción (remoto)
npm run db:migrate:remote
```

### 4. Configurar Cloudflare Turnstile y salt de IP
1. En el panel de Cloudflare → **Turnstile** → crea un widget gratuito para tu dominio.
2. Pega la **Site Key** pública en `TURNSTILE_SITE_KEY` dentro de `wrangler.toml`.
3. Guarda la **Secret Key** y una sal aleatoria para `ip_hash`:
```bash
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put IP_HASH_SALT
```
*(En desarrollo local sin claves configuradas en `localhost`/`127.0.0.1`, el bypass de Turnstile se habilita automáticamente de forma controlada.)*

### 5. Ajustar `PUBLIC_ORIGIN` y desplegar
- Actualiza `PUBLIC_ORIGIN` en `wrangler.toml` con tu URL final (ej. `https://mibuzon.<tu-subdominio>.workers.dev` o tu dominio personalizado).
- Luego despliega:
```bash
npm run deploy
```

> **Reemplazar imágenes finales:** solo sustituye los archivos en `public/assets/buzones/buzon-1.webp` … `buzon-6.webp` (transparentes, poste centrado al 50% horizontal) y `public/assets/og/og-buzon-1.jpg` … `og-buzon-6.jpg` (`1200x630`, < 300 KB). No hace falta tocar código.

---

## Moderación segura previa al 31 de diciembre

1. Exportar pendientes en lotes de 100 (solo lectura, sin tokens/IPs/negocios):
   ```bash
   node scripts/export-pending.mjs --remote
   ```
2. Pegar cada lote junto con el prompt endurecido de `scripts/MODERATION_PROMPT.md`.
3. Revisar manualmente el JSON resultante y simular primero:
   ```bash
   node scripts/apply-moderation.mjs moderation-batches/decision-1.json --remote --dry-run
   ```
4. Aplicar cambios reversibles (`UPDATE`, nunca `DELETE`):
   ```bash
   node scripts/apply-moderation.mjs moderation-batches/decision-1.json --remote --approve-rest moderation-batches/moderation-batch-1.json
   ```

---

## Tests automatizados

```bash
npm test
```

## Checklist de verificación manual

- [ ] **Contraste `#FFFFFF` y colores oscuros:** en `/` selecciona blanco `#FFFFFF` → botones/bordes cambian a `#2F2A26` y el buzón aumenta su sombra. Prueba luego `#1D3557` y verifica legibilidad del texto de botón.
- [ ] **Vista previa en WhatsApp (público vs. privado):**
  - `/{slug}` muestra `og:title` con el nombre del negocio e imagen `og-buzon-{buzon_id}.jpg`.
  - `/{slug}?k={clave}` responde con `og:title` genérico (`Buzón privado de cartas`), `Cache-Control: no-store, private` y `X-Robots-Tag: noindex, nofollow`.
- [ ] **Filtro de malas palabras:** prueba groserías con acentos, leetspeak (`m13rd444`, `puuuutooo`), separadores (`p.u.t.o`), enlaces y teléfonos → deben bloquearse. Prueba `computadora`, `disputar`, `reputación`, `asistencia`, `qué brutal` y `se lucieron` → deben pasar.
- [ ] **Privacidad antes de `UNLOCK_AT`:** abre `GET /api/boards/{slug}/private` con `?k=` (o header `X-Board-Key`) antes de `2026-12-31T06:00:00Z` y confirma que el JSON devuelve únicamente `unlocked: false`, `total` y `sobres: [carta_id, ...]`, sin `texto` ni `autor`.
