import { BOARD_FULL_DISPLAY_LIMIT, BOARD_HARD_MAX_MESSAGES } from '../lib/catalog.js';
import {
  generateMessageId,
  generatePrivateKey,
  generateUniqueSlug,
  hashIp,
  isReservedSlug,
  sha256Hex,
  timingSafeEqual,
} from '../lib/crypto.js';
import { jsonResponse, resolvePublicOrigin } from '../lib/security.js';
import { isDevBypassAllowed, verifyTurnstile } from '../lib/turnstile.js';
import { checkRateLimit, validateBoardPayload, validateMessagePayload } from '../lib/validation.js';
import { checkTextModeration, MODERATION_ERROR_MESSAGE } from '../moderation/filter.js';

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/;
const PUBLIC_BOARD_CACHE_TTL = 'public, max-age=20, s-maxage=45, stale-while-revalidate=90';

function getClientIp(request) {
  return (
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    ''
  );
}

function getPrivateKeyFromRequest(request, url) {
  const headerKey = request.headers.get('X-Board-Key');
  if (headerKey && headerKey.trim()) return headerKey.trim();
  const queryKey = url.searchParams.get('k');
  return queryKey ? queryKey.trim() : '';
}

function formatPublicBoard(row) {
  return {
    slug: row.slug,
    dueno_nombre: row.dueno_nombre,
    nombre_negocio: row.nombre_negocio,
    logo_data: row.logo_data || '',
    logo_forma: row.logo_forma || 'circulo',
    color_hex: row.color_hex || '#FFFFFF',
    buzon_id: Number(row.buzon_id || 1),
    created_at: row.created_at,
  };
}

function getDates(env) {
  return {
    submissionsCloseAt: env?.SUBMISSIONS_CLOSE_AT || '2026-12-31T03:00:00Z',
    unlockAt: env?.UNLOCK_AT || '2026-12-31T06:00:00Z',
    purgeAt: env?.PURGE_AT || '2027-01-31T06:00:00Z',
  };
}

async function readJsonBody(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

async function verifyOwnerAccess(env, slug, key) {
  if (!key || key.length < 8) return { ok: false, status: 403, error: 'Enlace privado inválido.' };

  const row = await env.DB.prepare(
    'SELECT slug, token_hash, dueno_nombre, nombre_negocio, logo_data, logo_forma, color_hex, buzon_id, created_at FROM boards WHERE slug = ? LIMIT 1'
  )
    .bind(slug)
    .first();

  if (!row) {
    return { ok: false, status: 404, error: 'No encontramos este buzón.' };
  }

  const keyHash = await sha256Hex(key);
  if (!timingSafeEqual(keyHash, row.token_hash)) {
    return { ok: false, status: 403, error: 'La clave privada no es válida para este buzón.' };
  }

  return { ok: true, board: row };
}

function getEdgeCache() {
  return typeof caches !== 'undefined' && caches.default ? caches.default : null;
}

export async function handleApi(request, env, ctx, nowMs = Date.now()) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const origin = resolvePublicOrigin(env, request.url);
  const dates = getDates(env);

  // GET /api/config
  if (path === '/api/config' && method === 'GET') {
    return jsonResponse(
      {
        appName: env?.APP_NAME || 'Mi Buzón',
        turnstileSiteKey: String(env?.TURNSTILE_SITE_KEY ?? '').trim(),
        devTurnstileBypass: isDevBypassAllowed(env, request.url),
        submissionsCloseAt: dates.submissionsCloseAt,
        unlockAt: dates.unlockAt,
        serverNow: new Date(nowMs).toISOString(),
      },
      200,
      { 'Cache-Control': 'no-store' }
    );
  }

  // POST /api/boards
  if (path === '/api/boards' && method === 'POST') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: 'Solicitud JSON inválida.' }, 400);

    const ip = getClientIp(request);
    const turnstile = await verifyTurnstile(body.turnstile_token, ip, env, request.url);
    if (!turnstile.ok) {
      return jsonResponse({ error: turnstile.error }, turnstile.status || 400);
    }

    const validation = validateBoardPayload(body);
    if (!validation.ok) {
      return jsonResponse({ error: validation.error }, 400);
    }

    const ownerMod = checkTextModeration(validation.data.dueno_nombre, { fieldName: 'dueno_nombre' });
    if (!ownerMod.ok) {
      return jsonResponse({ error: MODERATION_ERROR_MESSAGE }, 400);
    }
    const bizMod = checkTextModeration(validation.data.nombre_negocio, { fieldName: 'nombre_negocio' });
    if (!bizMod.ok) {
      return jsonResponse({ error: MODERATION_ERROR_MESSAGE }, 400);
    }

    const slug = await generateUniqueSlug(env.DB, validation.data.nombre_negocio);
    const privateKey = generatePrivateKey();
    const tokenHash = await sha256Hex(privateKey);

    await env.DB.prepare(
      `INSERT INTO boards (slug, token_hash, dueno_nombre, nombre_negocio, logo_data, logo_forma, color_hex, buzon_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        slug,
        tokenHash,
        validation.data.dueno_nombre,
        validation.data.nombre_negocio,
        validation.data.logo_data,
        validation.data.logo_forma,
        validation.data.color_hex,
        validation.data.buzon_id
      )
      .run();

    const publicUrl = `${origin}/${slug}`;
    const privateUrl = `${origin}/${slug}?k=${encodeURIComponent(privateKey)}`;

    return jsonResponse(
      {
        slug,
        privateKey,
        publicUrl,
        privateUrl,
        submissionsCloseAt: dates.submissionsCloseAt,
        unlockAt: dates.unlockAt,
        board: {
          slug,
          ...validation.data,
        },
      },
      201,
      { 'Cache-Control': 'no-store' }
    );
  }

  // GET /api/boards/:slug
  const boardMatch = /^\/api\/boards\/([^/]+)$/.exec(path);
  if (boardMatch && method === 'GET') {
    const slug = decodeURIComponent(boardMatch[1]).toLowerCase();
    if (!SLUG_RE.test(slug) || isReservedSlug(slug)) {
      return jsonResponse({ error: 'Buzón no encontrado.' }, 404);
    }

    const cache = getEdgeCache();
    const cacheKey = new Request(`${url.origin}/api/boards/${slug}`, { method: 'GET' });
    if (cache) {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
    }

    const row = await env.DB.prepare(
      'SELECT slug, dueno_nombre, nombre_negocio, logo_data, logo_forma, color_hex, buzon_id, created_at FROM boards WHERE slug = ? LIMIT 1'
    )
      .bind(slug)
      .first();

    if (!row) {
      return jsonResponse({ error: 'Buzón no encontrado.' }, 404, {
        'Cache-Control': 'public, max-age=15',
      });
    }

    const countRow = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM messages WHERE slug = ? AND estado != 'oculto'"
    )
      .bind(slug)
      .first();
    const messageCount = Number(countRow?.cnt ?? 0);

    const payload = {
      board: formatPublicBoard(row),
      appName: env?.APP_NAME || 'Mi Buzón',
      submissionsCloseAt: dates.submissionsCloseAt,
      unlockAt: dates.unlockAt,
      turnstileSiteKey: String(env?.TURNSTILE_SITE_KEY ?? '').trim(),
      devTurnstileBypass: isDevBypassAllowed(env, request.url),
      messageCount,
      isFull: messageCount >= BOARD_FULL_DISPLAY_LIMIT,
    };

    const res = jsonResponse(payload, 200, {
      'Cache-Control': PUBLIC_BOARD_CACHE_TTL,
    });

    if (cache && ctx?.waitUntil) {
      ctx.waitUntil(cache.put(cacheKey, res.clone()));
    } else if (cache) {
      await cache.put(cacheKey, res.clone());
    }
    return res;
  }

  // POST /api/boards/:slug/messages
  const msgPostMatch = /^\/api\/boards\/([^/]+)\/messages$/.exec(path);
  if (msgPostMatch && method === 'POST') {
    const slug = decodeURIComponent(msgPostMatch[1]).toLowerCase();
    if (!SLUG_RE.test(slug) || isReservedSlug(slug)) {
      return jsonResponse({ error: 'Buzón no encontrado.' }, 404);
    }

    const closeAtMs = Date.parse(dates.submissionsCloseAt);
    if (Number.isFinite(closeAtMs) && nowMs >= closeAtMs) {
      return jsonResponse(
        { error: 'Este buzón cerró para preparar la apertura del 31 de diciembre.' },
        403,
        { 'Cache-Control': 'no-store' }
      );
    }

    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: 'Solicitud JSON inválida.' }, 400);

    const ip = getClientIp(request);
    const turnstile = await verifyTurnstile(body.turnstile_token, ip, env, request.url);
    if (!turnstile.ok) {
      return jsonResponse({ error: turnstile.error }, turnstile.status || 400);
    }

    const boardExists = await env.DB.prepare('SELECT 1 FROM boards WHERE slug = ? LIMIT 1')
      .bind(slug)
      .first();
    if (!boardExists) {
      return jsonResponse({ error: 'No encontramos este buzón.' }, 404);
    }

    const countRow = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM messages WHERE slug = ? AND estado != 'oculto'"
    )
      .bind(slug)
      .first();
    const currentCount = Number(countRow?.cnt ?? 0);
    if (currentCount >= BOARD_HARD_MAX_MESSAGES) {
      return jsonResponse(
        {
          error: '¡Este buzón ya se llenó! Alcanzó el límite de cartas para este fin de año.',
          full: true,
        },
        403,
        { 'Cache-Control': 'no-store' }
      );
    }

    const salt = String(env?.IP_HASH_SALT || 'mibuzon-ip-salt');
    const ipHash = await hashIp(ip, salt);
    const rateCheck = await checkRateLimit(env.DB, slug, ipHash, nowMs);
    if (!rateCheck.ok) {
      return jsonResponse({ error: rateCheck.error }, 429, { 'Cache-Control': 'no-store' });
    }

    const validation = validateMessagePayload(body);
    if (!validation.ok) {
      return jsonResponse({ error: validation.error }, 400);
    }

    const authorMod = checkTextModeration(validation.data.autor, { fieldName: 'autor' });
    if (!authorMod.ok) {
      return jsonResponse({ error: MODERATION_ERROR_MESSAGE }, 400);
    }
    const textMod = checkTextModeration(validation.data.texto, { fieldName: 'mensaje' });
    if (!textMod.ok) {
      return jsonResponse({ error: MODERATION_ERROR_MESSAGE }, 400);
    }

    const id = generateMessageId();
    await env.DB.prepare(
      `INSERT INTO messages (id, slug, autor, texto, carta_id, estado, ip_hash)
       VALUES (?, ?, ?, ?, ?, 'pendiente', ?)`
    )
      .bind(id, slug, validation.data.autor, validation.data.texto, validation.data.carta_id, ipHash)
      .run();

    // Si alcanzó el umbral visual de "buzón lleno" (27), invalidar caché Edge pública
    if (currentCount + 1 >= BOARD_FULL_DISPLAY_LIMIT) {
      const cache = getEdgeCache();
      if (cache) {
        const cacheKey = new Request(`${url.origin}/api/boards/${slug}`, { method: 'GET' });
        if (ctx?.waitUntil) ctx.waitUntil(cache.delete(cacheKey));
        else await cache.delete(cacheKey);
      }
    }

    return jsonResponse({ ok: true, id }, 201, { 'Cache-Control': 'no-store' });
  }

  // GET /api/boards/:slug/private
  const privateMatch = /^\/api\/boards\/([^/]+)\/private$/.exec(path);
  if (privateMatch && method === 'GET') {
    const slug = decodeURIComponent(privateMatch[1]).toLowerCase();
    const privateHeaders = {
      'Cache-Control': 'no-store, private',
      'X-Robots-Tag': 'noindex, nofollow',
    };

    if (!SLUG_RE.test(slug) || isReservedSlug(slug)) {
      return jsonResponse({ error: 'Buzón no encontrado.' }, 404, privateHeaders);
    }

    const key = getPrivateKeyFromRequest(request, url);
    const auth = await verifyOwnerAccess(env, slug, key);
    if (!auth.ok) {
      return jsonResponse({ error: auth.error }, auth.status, privateHeaders);
    }

    const unlockAtMs = Date.parse(dates.unlockAt);
    const unlocked = Number.isFinite(unlockAtMs) ? nowMs >= unlockAtMs : false;
    const requireApproved = String(env?.REQUIRE_APPROVED_ONLY ?? 'false') === 'true';

    if (!unlocked) {
      // Antes del desbloqueo NUNCA consultar ni devolver autor ni texto
      const rows = await env.DB.prepare(
        `SELECT carta_id FROM messages
         WHERE slug = ? AND estado != 'oculto'
         ORDER BY created_at ASC`
      )
        .bind(slug)
        .all();

      const sobres = (rows?.results || []).map((r) => Number(r.carta_id || 1));

      return jsonResponse(
        {
          unlocked: false,
          serverNow: new Date(nowMs).toISOString(),
          unlockAt: dates.unlockAt,
          submissionsCloseAt: dates.submissionsCloseAt,
          publicUrl: `${origin}/${slug}`,
          board: formatPublicBoard(auth.board),
          total: sobres.length,
          sobres,
        },
        200,
        privateHeaders
      );
    }

    const sql = requireApproved
      ? `SELECT id, autor, texto, carta_id, estado, created_at FROM messages
         WHERE slug = ? AND estado = 'aprobado'
         ORDER BY created_at DESC`
      : `SELECT id, autor, texto, carta_id, estado, created_at FROM messages
         WHERE slug = ? AND estado != 'oculto'
         ORDER BY created_at DESC`;

    const rows = await env.DB.prepare(sql).bind(slug).all();
    const messages = (rows?.results || []).map((r) => ({
      id: r.id,
      autor: r.autor,
      texto: r.texto,
      carta_id: Number(r.carta_id || 1),
      estado: r.estado,
      created_at: r.created_at,
    }));

    return jsonResponse(
      {
        unlocked: true,
        serverNow: new Date(nowMs).toISOString(),
        unlockAt: dates.unlockAt,
        submissionsCloseAt: dates.submissionsCloseAt,
        publicUrl: `${origin}/${slug}`,
        board: formatPublicBoard(auth.board),
        total: messages.length,
        messages,
      },
      200,
      privateHeaders
    );
  }

  // PATCH /api/boards/:slug/messages/:id
  const patchMatch = /^\/api\/boards\/([^/]+)\/messages\/([^/]+)$/.exec(path);
  if (patchMatch && method === 'PATCH') {
    const slug = decodeURIComponent(patchMatch[1]).toLowerCase();
    const messageId = decodeURIComponent(patchMatch[2]);
    const privateHeaders = {
      'Cache-Control': 'no-store, private',
      'X-Robots-Tag': 'noindex, nofollow',
    };

    if (!SLUG_RE.test(slug) || isReservedSlug(slug)) {
      return jsonResponse({ error: 'Buzón no encontrado.' }, 404, privateHeaders);
    }

    const key = getPrivateKeyFromRequest(request, url);
    const auth = await verifyOwnerAccess(env, slug, key);
    if (!auth.ok) {
      return jsonResponse({ error: auth.error }, auth.status, privateHeaders);
    }

    const body = await readJsonBody(request);
    const nuevoEstado = String(body?.estado ?? '').trim().toLowerCase();
    if (nuevoEstado !== 'oculto' && nuevoEstado !== 'aprobado') {
      return jsonResponse({ error: 'Estado no válido.' }, 400, privateHeaders);
    }

    const result = await env.DB.prepare(
      'UPDATE messages SET estado = ? WHERE id = ? AND slug = ?'
    )
      .bind(nuevoEstado, messageId, slug)
      .run();

    const changed = Number(result?.meta?.changes ?? 0);
    if (changed === 0) {
      return jsonResponse({ error: 'Carta no encontrada.' }, 404, privateHeaders);
    }

    return jsonResponse({ ok: true, id: messageId, estado: nuevoEstado }, 200, privateHeaders);
  }

  return jsonResponse({ error: 'Ruta no encontrada.' }, 404);
}
