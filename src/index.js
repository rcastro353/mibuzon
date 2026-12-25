import { handleApi } from './routes/api.js';
import { handleBoardPage } from './routes/og.js';
import { withSecurityHeaders } from './lib/security.js';
import { purgeIfDue } from './lib/purge.js';

const BOARD_PATH_RE = /^\/([a-z0-9][a-z0-9-]{1,48}[a-z0-9])\/?$/i;

export async function handleFetch(request, env, ctx, nowMs = Date.now()) {
  const url = new URL(request.url);
  const path = url.pathname;

  try {
    // 1) Rutas de API
    if (path.startsWith('/api/')) {
      return await handleApi(request, env, ctx, nowMs);
    }

    // 2) Archivos estáticos explícitos y raíz
    if (
      path === '/' ||
      path === '/index.html' ||
      path === '/favicon.svg' ||
      path === '/robots.txt' ||
      path.startsWith('/assets/') ||
      path.startsWith('/css/') ||
      path.startsWith('/js/')
    ) {
      const assetRes = await env.ASSETS.fetch(request);
      return withSecurityHeaders(assetRes);
    }

    // Evitar acceso directo sin slug a la plantilla board.html
    if (path === '/board.html') {
      return Response.redirect(`${url.origin}/`, 302);
    }

    // 3) Ruta dinámica de buzón /{slug} o /{slug}?k={clave}
    const boardMatch = BOARD_PATH_RE.exec(path);
    if (boardMatch && (request.method === 'GET' || request.method === 'HEAD')) {
      return await handleBoardPage(request, env, ctx, boardMatch[1]);
    }

    // Fallback a assets (o 404 con cabeceras de seguridad)
    const fallback = await env.ASSETS.fetch(request);
    return withSecurityHeaders(fallback);
  } catch (err) {
    console.error('Worker error:', err?.message || err);
    return withSecurityHeaders(
      new Response(JSON.stringify({ error: 'Ocurrió un error interno. Intenta de nuevo.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    );
  }
}

export default {
  fetch(request, env, ctx) {
    return handleFetch(request, env, ctx, Date.now());
  },

  async scheduled(_event, env, ctx) {
    const task = purgeIfDue(env, Date.now()).then((result) => {
      console.log('Cron purge check:', JSON.stringify(result));
    });
    if (ctx?.waitUntil) ctx.waitUntil(task);
    else await task;
  },
};
