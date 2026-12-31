import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBrandTheme,
  computePastelBackground,
  hexToHsl,
  hslToHex,
} from '../public/js/shared/color.js';
import { generatePrivateKey, sha256Hex } from '../src/lib/crypto.js';
import { purgeIfDue } from '../src/lib/purge.js';
import { handleFetch } from '../src/index.js';

/**
 * D1 en memoria mínima para pruebas de integración sin red ni SQLite nativo.
 */
function createMockD1() {
  const boards = new Map();
  const messages = [];

  function prepare(sql) {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    const bind = (...params) => ({
      sql: normalized,
      params,
      async first() {
        if (normalized.startsWith('SELECT 1 FROM boards WHERE slug = ?')) {
          return boards.has(params[0]) ? { 1: 1 } : null;
        }
        if (normalized.includes('FROM boards WHERE slug = ?')) {
          return boards.get(params[0]) || null;
        }
        if (normalized.includes("COUNT(*) AS cnt FROM messages WHERE slug = ? AND estado != 'oculto'")) {
          const [slug] = params;
          const cnt = messages.filter((m) => m.slug === slug && m.estado !== 'oculto').length;
          return { cnt };
        }
        if (normalized.includes('COUNT(*) AS cnt FROM messages WHERE slug = ?')) {
          const [slug, ipHash, since] = params;
          const cnt = messages.filter(
            (m) => m.slug === slug && m.ip_hash === ipHash && m.created_at >= since
          ).length;
          return { cnt };
        }
        if (normalized.includes('COUNT(*) AS cnt FROM messages WHERE ip_hash = ?')) {
          const [ipHash, since] = params;
          const cnt = messages.filter((m) => m.ip_hash === ipHash && m.created_at >= since).length;
          return { cnt };
        }
        return null;
      },
      async all() {
        if (normalized.startsWith('SELECT carta_id FROM messages')) {
          const [slug] = params;
          return {
            results: messages
              .filter((m) => m.slug === slug && m.estado !== 'oculto')
              .map((m) => ({ carta_id: m.carta_id })),
          };
        }
        if (normalized.startsWith('SELECT id, autor, texto, carta_id, estado, created_at FROM messages')) {
          const [slug] = params;
          const approvedOnly = normalized.includes("estado = 'aprobado'");
          return {
            results: messages.filter((m) => {
              if (m.slug !== slug) return false;
              if (approvedOnly) return m.estado === 'aprobado';
              return m.estado !== 'oculto';
            }),
          };
        }
        return { results: [] };
      },
      async run() {
        if (normalized.startsWith('INSERT INTO boards')) {
          const [slug, token_hash, private_key, dueno_nombre, nombre_negocio, logo_data, logo_forma, color_hex, buzon_id] = params;
          boards.set(slug, {
            slug,
            token_hash,
            private_key,
            dueno_nombre,
            nombre_negocio,
            logo_data,
            logo_forma,
            color_hex,
            buzon_id,
            created_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
          });
          return { meta: { changes: 1 } };
        }
        if (normalized.startsWith('INSERT INTO messages')) {
          const [id, slug, autor, texto, carta_id, estado, ip_hash] = params;
          messages.push({
            id,
            slug,
            autor,
            texto,
            carta_id,
            estado,
            ip_hash,
            created_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
          });
          return { meta: { changes: 1 } };
        }
        if (normalized.startsWith('UPDATE messages SET estado = ?')) {
          const [estado, id, slug] = params;
          const found = messages.find((m) => m.id === id && m.slug === slug);
          if (!found) return { meta: { changes: 0 } };
          found.estado = estado;
          return { meta: { changes: 1 } };
        }
        if (normalized === 'DELETE FROM messages') {
          const changes = messages.length;
          messages.length = 0;
          return { meta: { changes } };
        }
        if (normalized === 'DELETE FROM boards') {
          const changes = boards.size;
          boards.clear();
          return { meta: { changes } };
        }
        return { meta: { changes: 0 } };
      },
    });

    return {
      bind,
      first: () => bind().first(),
      all: () => bind().all(),
      run: () => bind().run(),
    };
  }

  return {
    _boards: boards,
    _messages: messages,
    prepare,
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  };
}

function createEnv(overrides = {}) {
  const boardTemplate =
    '<!DOCTYPE html><html><head><!-- OG_META --></head><body></body></html>';
  return {
    DB: createMockD1(),
    ASSETS: {
      async fetch() {
        return new Response(boardTemplate, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    },
    APP_NAME: 'Mi Buzón',
    PUBLIC_ORIGIN: 'https://mibuzon.pages.dev',
    SUBMISSIONS_CLOSE_AT: '2026-12-31T03:00:00Z',
    UNLOCK_AT: '2026-12-31T06:00:00Z',
    PURGE_AT: '2027-01-31T06:00:00Z',
    REQUIRE_APPROVED_ONLY: 'false',
    TURNSTILE_SITE_KEY: '',
    TURNSTILE_SECRET_KEY: '',
    ...overrides,
  };
}

test('contraste automático para #FFFFFF vs color oscuro y mezcla pastel RGB', () => {
  const whiteTheme = computeBrandTheme('#FFFFFF');
  assert.equal(whiteTheme.isLightBrand, true);
  assert.equal(whiteTheme.accent, '#2F2A26');
  assert.equal(whiteTheme.accentText, '#FFFFFF');
  assert.equal(computePastelBackground('#FFFFFF'), '#FBF9F7');

  const darkTheme = computeBrandTheme('#1D3557');
  assert.equal(darkTheme.isLightBrand, false);
  assert.equal(darkTheme.accent, '#1D3557');
  assert.equal(darkTheme.accentText, '#FFFFFF');

  const hsl = hexToHsl('#14B8A6');
  assert.ok(hsl.h >= 170 && hsl.h <= 176);
  const roundTrip = hslToHex(hsl.h, hsl.s, hsl.l);
  assert.ok(roundTrip === '#14B8A6' || roundTrip === '#14B8A5', `Got ${roundTrip}`);
  assert.equal(hslToHex(0, 0, 100), '#FFFFFF');
});

test('clave privada criptográfica de 16 caracteres URL-safe y hash SHA-256', async () => {
  const k1 = generatePrivateKey();
  const k2 = generatePrivateKey();
  assert.equal(k1.length, 16);
  assert.match(k1, /^[A-Za-z0-9_-]{16}$/);
  assert.notEqual(k1, k2);
  const hash = await sha256Hex(k1);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.notEqual(hash, k1);
});

test('flujo completo: creación, envío, privacidad pre-desbloqueo, OG público vs privado, ocultar y purga', async () => {
  const env = createEnv();
  const beforeUnlock = Date.parse('2026-12-26T12:00:00Z');
  const afterUnlock = Date.parse('2026-12-31T07:00:00Z');
  const afterPurge = Date.parse('2027-02-01T10:00:00Z');

  // 1. Crear buzón en localhost (permite bypass controlado de Turnstile en dev)
  const createReq = new Request('http://localhost:8787/api/boards', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      dueno_nombre: 'Valeria',
      nombre_negocio: 'Café La Esquina',
      logo_data: '',
      logo_forma: 'circulo',
      color_hex: '#FFFFFF',
      buzon_id: 2,
    }),
  });
  const createRes = await handleFetch(createReq, env, null, beforeUnlock);
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.equal(created.slug, 'cafe-la-esquina');
  assert.ok(created.privateKey.length >= 16);

  // Confirmar que token_hash NO almacena la clave en plano, pero private_key sí se guarda para recuperación admin
  const storedBoard = env.DB._boards.get(created.slug);
  assert.notEqual(storedBoard.token_hash, created.privateKey);
  assert.equal(storedBoard.token_hash, await sha256Hex(created.privateKey));
  assert.equal(storedBoard.private_key, created.privateKey);

  // Confirmar que GET público /api/boards/:slug NUNCA expone private_key ni token_hash
  const publicBoardRaw = await (
    await handleFetch(new Request(`http://localhost:8787/api/boards/${created.slug}`), env, null, beforeUnlock)
  ).text();
  assert.equal(publicBoardRaw.includes('private_key'), false);
  assert.equal(publicBoardRaw.includes('token_hash'), false);
  assert.equal(publicBoardRaw.includes(created.privateKey), false);

  // 2. Enviar una carta válida
  const secretAuthor = 'María Secreta';
  const secretText = 'Un abrazo enorme desde Managua, felicidades por el 2026.';
  const msgReq = new Request(`http://localhost:8787/api/boards/${created.slug}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' },
    body: JSON.stringify({
      autor: secretAuthor,
      texto: secretText,
      carta_id: 4,
    }),
  });
  const msgRes = await handleFetch(msgReq, env, null, beforeUnlock);
  assert.equal(msgRes.status, 201);
  const { id: msgId } = await msgRes.json();

  // Confirmar que GET público devuelve sobres (solo carta_id) sin filtrar autor ni texto
  const pubAfterMsgRaw = await (
    await handleFetch(new Request(`http://localhost:8787/api/boards/${created.slug}`), env, null, beforeUnlock)
  ).text();
  assert.equal(pubAfterMsgRaw.includes(secretAuthor), false);
  assert.equal(pubAfterMsgRaw.includes(secretText), false);
  const pubAfterMsg = JSON.parse(pubAfterMsgRaw);
  assert.deepEqual(pubAfterMsg.sobres, [4]);

  // 3. Rechazar clave privada incorrecta con 403
  const badKeyRes = await handleFetch(
    new Request(`http://localhost:8787/api/boards/${created.slug}/private`, {
      headers: { 'X-Board-Key': 'clave-equivocada-123' },
    }),
    env,
    null,
    beforeUnlock
  );
  assert.equal(badKeyRes.status, 403);

  // 4. ANTES de UNLOCK_AT: el JSON privado NO debe filtrar autor ni texto
  const lockedRes = await handleFetch(
    new Request(`http://localhost:8787/api/boards/${created.slug}/private`, {
      headers: { 'X-Board-Key': created.privateKey },
    }),
    env,
    null,
    beforeUnlock
  );
  assert.equal(lockedRes.status, 200);
  assert.equal(lockedRes.headers.get('Cache-Control'), 'no-store, private');
  assert.equal(lockedRes.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  const lockedRaw = await lockedRes.text();
  assert.equal(lockedRaw.includes(secretAuthor), false);
  assert.equal(lockedRaw.includes(secretText), false);
  const lockedData = JSON.parse(lockedRaw);
  assert.equal(lockedData.unlocked, false);
  assert.equal(lockedData.total, 1);
  assert.deepEqual(lockedData.sobres, [4]);

  // 5. OG público vs privado (?k=)
  const pubOgRes = await handleFetch(
    new Request(`https://mibuzon.pages.dev/${created.slug}`),
    env,
    null,
    beforeUnlock
  );
  assert.equal(pubOgRes.status, 200);
  const pubHtml = await pubOgRes.text();
  assert.ok(pubHtml.includes('Déjale una carta a Café La Esquina'));
  assert.ok(pubHtml.includes('https://mibuzon.pages.dev/assets/og/og-buzon-2.jpg'));

  const privOgRes = await handleFetch(
    new Request(`https://mibuzon.pages.dev/${created.slug}?k=${created.privateKey}`),
    env,
    null,
    beforeUnlock
  );
  assert.equal(privOgRes.status, 200);
  assert.equal(privOgRes.headers.get('Cache-Control'), 'no-store, private');
  assert.equal(privOgRes.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  const privHtml = await privOgRes.text();
  assert.ok(privHtml.includes('Buzón privado de cartas'));
  assert.equal(privHtml.includes('Café La Esquina'), false);

  // 6. DESDE UNLOCK_AT: devuelve cartas y permite ocultarlas con PATCH
  const unlockedRes = await handleFetch(
    new Request(`http://localhost:8787/api/boards/${created.slug}/private`, {
      headers: { 'X-Board-Key': created.privateKey },
    }),
    env,
    null,
    afterUnlock
  );
  assert.equal(unlockedRes.status, 200);
  const unlockedData = await unlockedRes.json();
  assert.equal(unlockedData.unlocked, true);
  assert.equal(unlockedData.messages.length, 1);
  assert.equal(unlockedData.messages[0].autor, secretAuthor);

  const hideRes = await handleFetch(
    new Request(`http://localhost:8787/api/boards/${created.slug}/messages/${msgId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Board-Key': created.privateKey },
      body: JSON.stringify({ estado: 'oculto' }),
    }),
    env,
    null,
    afterUnlock
  );
  assert.equal(hideRes.status, 200);

  const afterHideRes = await handleFetch(
    new Request(`http://localhost:8787/api/boards/${created.slug}/private`, {
      headers: { 'X-Board-Key': created.privateKey },
    }),
    env,
    null,
    afterUnlock
  );
  const afterHideData = await afterHideRes.json();
  assert.equal(afterHideData.total, 0);

  // 7. Cron de purga: NO borra antes de PURGE_AT, SÍ borra desde PURGE_AT
  const noPurge = await purgeIfDue(env, afterUnlock);
  assert.equal(noPurge.purged, false);
  assert.equal(env.DB._boards.size, 1);

  const didPurge = await purgeIfDue(env, afterPurge);
  assert.equal(didPurge.purged, true);
  assert.equal(env.DB._boards.size, 0);
  assert.equal(env.DB._messages.length, 0);
});

test('catálogo ampliado: acepta buzon_id 12 y carta_id 10, rechaza 13 y 11', async () => {
  const env = createEnv();
  const now = Date.parse('2026-12-26T12:00:00Z');

  // Rechaza buzon_id: 13
  const badBoardRes = await handleFetch(
    new Request('http://localhost:8787/api/boards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dueno_nombre: 'Ana',
        nombre_negocio: 'Florería Sol',
        logo_data: '',
        logo_forma: 'circulo',
        color_hex: '#FFFFFF',
        buzon_id: 13,
      }),
    }),
    env,
    null,
    now
  );
  assert.equal(badBoardRes.status, 400);

  // Acepta buzon_id: 12
  const okBoardRes = await handleFetch(
    new Request('http://localhost:8787/api/boards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dueno_nombre: 'Ana',
        nombre_negocio: 'Florería Sol',
        logo_data: '',
        logo_forma: 'circulo',
        color_hex: '#FFFFFF',
        buzon_id: 12,
      }),
    }),
    env,
    null,
    now
  );
  assert.equal(okBoardRes.status, 201);
  const { slug } = await okBoardRes.json();

  // OG apunta a og-buzon-12.jpg
  const ogRes = await handleFetch(
    new Request(`https://mibuzon.revista-backend.workers.dev/${slug}`),
    env,
    null,
    now
  );
  const ogHtml = await ogRes.text();
  assert.ok(ogHtml.includes('og-buzon-12.jpg'));

  // Rechaza carta_id: 11
  const badMsgRes = await handleFetch(
    new Request(`http://localhost:8787/api/boards/${slug}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '5.6.7.8' },
      body: JSON.stringify({
        autor: 'Luis',
        texto: 'Qué buen servicio todo el año.',
        carta_id: 11,
      }),
    }),
    env,
    null,
    now
  );
  assert.equal(badMsgRes.status, 400);

  // Acepta carta_id: 10
  const okMsgRes = await handleFetch(
    new Request(`http://localhost:8787/api/boards/${slug}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '5.6.7.8' },
      body: JSON.stringify({
        autor: 'Luis',
        texto: 'Qué buen servicio todo el año.',
        carta_id: 10,
      }),
    }),
    env,
    null,
    now
  );
  assert.equal(okMsgRes.status, 201);
});

test('límite por buzón: isFull en 27, permite 28-30 en vuelo y bloquea #31 con 403', async () => {
  const env = createEnv();
  const now = Date.parse('2026-12-26T12:00:00Z');

  const boardRes = await handleFetch(
    new Request('http://localhost:8787/api/boards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dueno_nombre: 'Carlos',
        nombre_negocio: 'Panadería Norte',
        logo_data: '',
        logo_forma: 'circulo',
        color_hex: '#FFFFFF',
        buzon_id: 7,
      }),
    }),
    env,
    null,
    now
  );
  const { slug } = await boardRes.json();

  const sendOne = (n) =>
    handleFetch(
      new Request(`http://localhost:8787/api/boards/${slug}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': `10.0.0.${n}`,
        },
        body: JSON.stringify({
          autor: `Cliente ${n}`,
          texto: `Muchas felicidades por su excelente trabajo en el año 2026 (${n}).`,
          carta_id: 1,
        }),
      }),
      env,
      null,
      now
    );

  // Enviar 26 cartas: aún no está lleno
  for (let i = 1; i <= 26; i++) {
    const r = await sendOne(i);
    assert.equal(r.status, 201, `Carta #${i} debió ser 201`);
  }
  const board26 = await (
    await handleFetch(new Request(`http://localhost:8787/api/boards/${slug}`), env, null, now)
  ).json();
  assert.equal(board26.messageCount, 26);
  assert.equal(board26.isFull, false);

  // Carta #27: isFull pasa a true
  assert.equal((await sendOne(27)).status, 201);
  const board27 = await (
    await handleFetch(new Request(`http://localhost:8787/api/boards/${slug}`), env, null, now)
  ).json();
  assert.equal(board27.messageCount, 27);
  assert.equal(board27.isFull, true);

  // Margen para envíos simultáneos en vuelo: #28, #29 y #30 pasan
  for (let i = 28; i <= 30; i++) {
    const r = await sendOne(i);
    assert.equal(r.status, 201, `Carta #${i} (margen simultáneo) debió ser 201`);
  }

  // Carta #31: rechazada con 403 y full: true
  const res31 = await sendOne(31);
  assert.equal(res31.status, 403);
  const body31 = await res31.json();
  assert.equal(body31.full, true);
});

test('shadow-hide silencioso: responde 201 al emisor pero oculta ofensas y no consume cupo', async () => {
  const env = createEnv();
  const beforeUnlock = Date.parse('2026-12-26T12:00:00Z');
  const afterUnlock = Date.parse('2026-12-31T07:00:00Z');

  const boardRes = await handleFetch(
    new Request('http://localhost:8787/api/boards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dueno_nombre: 'Sofía',
        nombre_negocio: 'Boutique Luna',
        logo_data: '',
        logo_forma: 'circulo',
        color_hex: '#FFFFFF',
        buzon_id: 9,
      }),
    }),
    env,
    null,
    beforeUnlock
  );
  const { slug, privateKey } = await boardRes.json();

  // Enviar carta ofensiva / crítica destructiva
  const trollRes = await handleFetch(
    new Request(`http://localhost:8787/api/boards/${slug}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '9.9.9.9' },
      body: JSON.stringify({
        autor: 'Hater',
        texto: 'Son unos estafadores, pésimo servicio no compren aquí.',
        carta_id: 1,
      }),
    }),
    env,
    null,
    beforeUnlock
  );
  // Al emisor le responde 201 normal sin alertarle del bloqueo
  assert.equal(trollRes.status, 201);
  const trollData = await trollRes.json();
  assert.equal(trollData.ok, true);

  // En D1 queda guardada como 'oculto'
  assert.equal(env.DB._messages.length, 1);
  assert.equal(env.DB._messages[0].estado, 'oculto');

  // Antes de desbloqueo: no suma ni sobres ni total
  const lockedData = await (
    await handleFetch(
      new Request(`http://localhost:8787/api/boards/${slug}/private`, {
        headers: { 'X-Board-Key': privateKey },
      }),
      env,
      null,
      beforeUnlock
    )
  ).json();
  assert.equal(lockedData.total, 0);
  assert.deepEqual(lockedData.sobres, []);

  // Después de desbloqueo: el dueño jamás la ve
  const unlockedData = await (
    await handleFetch(
      new Request(`http://localhost:8787/api/boards/${slug}/private`, {
        headers: { 'X-Board-Key': privateKey },
      }),
      env,
      null,
      afterUnlock
    )
  ).json();
  assert.equal(unlockedData.total, 0);
  assert.deepEqual(unlockedData.messages, []);

  // No consume el cupo de 27/30 del buzón ni aparece en los sobres públicos
  const pubData = await (
    await handleFetch(new Request(`http://localhost:8787/api/boards/${slug}`), env, null, beforeUnlock)
  ).json();
  assert.equal(pubData.messageCount, 0);
  assert.deepEqual(pubData.sobres, []);
  assert.equal(pubData.isFull, false);
});
