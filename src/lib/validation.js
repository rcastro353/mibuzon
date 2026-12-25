import { MAX_BUZON_ID, MAX_CARTA_ID } from './catalog.js';

const VALID_LOGO_SHAPES = new Set(['cuadro', 'circulo', 'rectangulo']);
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const DATA_IMAGE_RE = /^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/=]+)$/;
const MAX_LOGO_BYTES = 40 * 1024; // 40 KB máx. absoluto en servidor

function cleanSingleLine(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

export function estimateBase64Bytes(b64) {
  const len = b64.length;
  let padding = 0;
  if (b64.endsWith('==')) padding = 2;
  else if (b64.endsWith('=')) padding = 1;
  return Math.floor((len * 3) / 4) - padding;
}

export function validateBoardPayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Datos inválidos.' };
  }

  const dueno_nombre = cleanSingleLine(body.dueno_nombre);
  const nombre_negocio = cleanSingleLine(body.nombre_negocio);
  const logo_forma = cleanSingleLine(body.logo_forma || 'circulo').toLowerCase();
  const color_hex = cleanSingleLine(body.color_hex || '#FFFFFF').toUpperCase();
  const buzon_id = Number.parseInt(String(body.buzon_id ?? 1), 10);
  const logo_data = typeof body.logo_data === 'string' ? body.logo_data.trim() : '';

  if (!dueno_nombre || dueno_nombre.length > 30) {
    return { ok: false, error: 'Tu nombre debe tener entre 1 y 30 caracteres.' };
  }
  if (!nombre_negocio || nombre_negocio.length > 40) {
    return { ok: false, error: 'El nombre de tu emprendimiento debe tener entre 1 y 40 caracteres.' };
  }
  if (!VALID_LOGO_SHAPES.has(logo_forma)) {
    return { ok: false, error: 'Forma de plaquita inválida.' };
  }
  if (!HEX_COLOR_RE.test(color_hex)) {
    return { ok: false, error: 'El color debe ser un código hexadecimal válido (ej. #C84B31).' };
  }
  if (!Number.isInteger(buzon_id) || buzon_id < 1 || buzon_id > MAX_BUZON_ID) {
    return { ok: false, error: `Selecciona uno de los ${MAX_BUZON_ID} buzones disponibles.` };
  }

  if (logo_data) {
    const match = DATA_IMAGE_RE.exec(logo_data);
    if (!match) {
      return { ok: false, error: 'El formato del logo no es válido (usa WebP, JPG o PNG).' };
    }
    const bytes = estimateBase64Bytes(match[2]);
    if (bytes > MAX_LOGO_BYTES) {
      return { ok: false, error: 'El logo supera el límite máximo permitido de 40 KB.' };
    }
  }

  return {
    ok: true,
    data: {
      dueno_nombre,
      nombre_negocio,
      logo_data,
      logo_forma,
      color_hex,
      buzon_id,
    },
  };
}

export function validateMessagePayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Datos inválidos.' };
  }

  const autor = cleanSingleLine(body.autor);
  // Preservar saltos de línea simples en el mensaje, pero normalizar espacios extremos
  const texto = String(body.texto ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const carta_id = Number.parseInt(String(body.carta_id ?? 1), 10);

  if (!autor || autor.length > 30) {
    return { ok: false, error: 'Por favor escribe tu nombre (máximo 30 caracteres).' };
  }
  if (!texto || texto.length > 350) {
    return { ok: false, error: 'Tu mensaje debe tener entre 1 y 350 caracteres.' };
  }
  if (!Number.isInteger(carta_id) || carta_id < 1 || carta_id > MAX_CARTA_ID) {
    return { ok: false, error: `Selecciona uno de los ${MAX_CARTA_ID} diseños de carta.` };
  }

  return {
    ok: true,
    data: { autor, texto, carta_id },
  };
}

function toSqliteUtc(ms) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Rate limit ligero usando D1 + índice idx_messages_rate / idx_messages_ip_time:
 * - Máximo 3 cartas por IP hacia el mismo buzón cada 10 minutos
 * - Máximo 10 cartas por IP en total cada 60 minutos
 */
export async function checkRateLimit(db, slug, ipHash, nowMs = Date.now()) {
  if (!ipHash) return { ok: true };

  const tenMinAgo = toSqliteUtc(nowMs - 10 * 60 * 1000);
  const oneHourAgo = toSqliteUtc(nowMs - 60 * 60 * 1000);

  const boardCountRow = await db
    .prepare(
      'SELECT COUNT(*) AS cnt FROM messages WHERE slug = ? AND ip_hash = ? AND created_at >= ?'
    )
    .bind(slug, ipHash, tenMinAgo)
    .first();

  if (Number(boardCountRow?.cnt ?? 0) >= 3) {
    return {
      ok: false,
      error: 'Has enviado varias cartas seguidas a este buzón. Espera unos minutos e intenta de nuevo.',
    };
  }

  const globalCountRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM messages WHERE ip_hash = ? AND created_at >= ?')
    .bind(ipHash, oneHourAgo)
    .first();

  if (Number(globalCountRow?.cnt ?? 0) >= 10) {
    return {
      ok: false,
      error: 'Alcanzaste el límite de envíos por hora. Intenta más tarde.',
    };
  }

  return { ok: true };
}
