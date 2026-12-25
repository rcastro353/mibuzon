const RESERVED_SLUGS = new Set([
  'api',
  'assets',
  'css',
  'js',
  'board',
  'index',
  'favicon',
  'robots',
  'sitemap',
  'admin',
  'health',
  'static',
  'public',
  'privacy',
  'terms',
]);

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Genera una clave privada criptográficamente aleatoria de 16 caracteres URL-safe.
 */
export function generatePrivateKey() {
  const bytes = new Uint8Array(12); // 12 bytes -> 16 chars Base64URL
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

/**
 * Calcula hash SHA-256 en hexadecimal.
 */
export async function sha256Hex(input) {
  const data = new TextEncoder().encode(String(input ?? ''));
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Comparación en tiempo constante para evitar timing attacks al validar token_hash.
 */
export function timingSafeEqual(a, b) {
  const strA = String(a ?? '');
  const strB = String(b ?? '');
  if (strA.length !== strB.length) return false;
  let diff = 0;
  for (let i = 0; i < strA.length; i++) {
    diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
  }
  return diff === 0;
}

export function generateMessageId() {
  return crypto.randomUUID();
}

export async function hashIp(ip, salt = 'mibuzon-default-salt') {
  if (!ip) return '';
  return sha256Hex(`${salt}:${ip}`);
}

export function isReservedSlug(slug) {
  return RESERVED_SLUGS.has(String(slug ?? '').toLowerCase());
}

/**
 * Convierte un nombre de emprendimiento en un slug limpio en minúsculas sin acentos.
 */
export function slugify(name) {
  const base = String(name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36)
    .replace(/-+$/g, '');

  let slug = base;
  if (slug.length < 3) {
    slug = `${slug || 'buzon'}-${randomShortSuffix(3)}`;
  }
  if (isReservedSlug(slug)) {
    slug = `${slug}-buzon`;
  }
  return slug;
}

function randomShortSuffix(length = 3) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

/**
 * Busca un slug disponible en D1; si ya existe, prueba "-2", "-3" o sufijo aleatorio corto.
 */
export async function generateUniqueSlug(db, nombreNegocio) {
  const base = slugify(nombreNegocio);
  const exists = await db.prepare('SELECT 1 FROM boards WHERE slug = ? LIMIT 1').bind(base).first();
  if (!exists) return base;

  for (let i = 2; i <= 5; i++) {
    const candidate = `${base}-${i}`;
    const taken = await db.prepare('SELECT 1 FROM boards WHERE slug = ? LIMIT 1').bind(candidate).first();
    if (!taken) return candidate;
  }

  for (let i = 0; i < 6; i++) {
    const candidate = `${base}-${randomShortSuffix(3)}`;
    const taken = await db.prepare('SELECT 1 FROM boards WHERE slug = ? LIMIT 1').bind(candidate).first();
    if (!taken) return candidate;
  }

  return `${base}-${randomShortSuffix(5)}`;
}
