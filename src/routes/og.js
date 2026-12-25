import { MAX_BUZON_ID } from '../lib/catalog.js';
import { isReservedSlug } from '../lib/crypto.js';
import { escapeHtmlAttr, resolvePublicOrigin, withSecurityHeaders } from '../lib/security.js';

const OG_HTML_CACHE_TTL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';

function getEdgeCache() {
  return typeof caches !== 'undefined' && caches.default ? caches.default : null;
}

function buildMetaTags({ title, description, image, url, robots }) {
  const lines = [
    `<title>${escapeHtmlAttr(title)}</title>`,
    `<meta name="description" content="${escapeHtmlAttr(description)}">`,
    `<meta property="og:title" content="${escapeHtmlAttr(title)}">`,
    `<meta property="og:description" content="${escapeHtmlAttr(description)}">`,
    `<meta property="og:type" content="website">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${escapeHtmlAttr(title)}">`,
    `<meta name="twitter:description" content="${escapeHtmlAttr(description)}">`,
  ];
  if (image) {
    lines.push(`<meta property="og:image" content="${escapeHtmlAttr(image)}">`);
    lines.push(`<meta name="twitter:image" content="${escapeHtmlAttr(image)}">`);
  }
  if (url) {
    lines.push(`<meta property="og:url" content="${escapeHtmlAttr(url)}">`);
  }
  if (robots) {
    lines.push(`<meta name="robots" content="${escapeHtmlAttr(robots)}">`);
  }
  return lines.join('\n  ');
}

function injectMeta(html, metaHtml) {
  const marker = '<!-- OG_META -->';
  if (html.includes(marker)) {
    return html.replace(marker, metaHtml);
  }
  return html.replace('</head>', `  ${metaHtml}\n</head>`);
}

function renderNotFoundHtml(appName) {
  const safeApp = escapeHtmlAttr(appName || 'Mi Buzón');
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Buzón no encontrado · ${safeApp}</title>
  <link rel="stylesheet" href="/css/base.css">
</head>
<body class="page-cream">
  <main class="container center-state">
    <div class="card-surface">
      <p class="eyebrow">${safeApp}</p>
      <h1 class="title-lg">No encontramos este buzón</h1>
      <p class="muted">Verifica el enlace o crea el tuyo gratis para recibir cartas de fin de año.</p>
      <a class="btn btn-primary" href="/">Crear mi buzón gratis</a>
    </div>
  </main>
</body>
</html>`;
}

async function fetchBoardTemplate(request, env) {
  const templateUrl = new URL('/board.html', request.url);
  const res = await env.ASSETS.fetch(new Request(templateUrl.toString(), { method: 'GET' }));
  if (!res.ok) {
    throw new Error('No se pudo cargar board.html desde ASSETS');
  }
  return res.text();
}

export async function handleBoardPage(request, env, ctx, slug) {
  const url = new URL(request.url);
  const cleanSlug = String(slug ?? '').toLowerCase();
  const hasPrivateKey = url.searchParams.has('k');
  const origin = resolvePublicOrigin(env, request.url);
  const appName = env?.APP_NAME || 'Mi Buzón';

  if (isReservedSlug(cleanSlug)) {
    return env.ASSETS.fetch(request);
  }

  // Regla crítica de privacidad: si tiene ?k=, nunca revelar negocio ni cachear
  if (hasPrivateKey) {
    const html = await fetchBoardTemplate(request, env);
    const meta = buildMetaTags({
      title: 'Buzón privado de cartas',
      description: 'Accede a tu buzón privado de fin de año.',
      image: '',
      url: '',
      robots: 'noindex, nofollow',
    });
    return withSecurityHeaders(
      new Response(injectMeta(html, meta), {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store, private',
          'X-Robots-Tag': 'noindex, nofollow',
        },
      })
    );
  }

  // Vista pública: aprovechar caché corta en Edge para ahorrar lecturas en D1
  const cache = getEdgeCache();
  const cacheKey = new Request(`${url.origin}/${cleanSlug}`, { method: 'GET' });
  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  const board = await env.DB.prepare(
    'SELECT slug, nombre_negocio, buzon_id FROM boards WHERE slug = ? LIMIT 1'
  )
    .bind(cleanSlug)
    .first();

  if (!board) {
    return withSecurityHeaders(
      new Response(renderNotFoundHtml(appName), {
        status: 404,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=15',
        },
      })
    );
  }

  const buzonId = Math.min(MAX_BUZON_ID, Math.max(1, Number(board.buzon_id || 1)));
  const html = await fetchBoardTemplate(request, env);
  const meta = buildMetaTags({
    title: `Déjale una carta a ${board.nombre_negocio} 📪`,
    description: 'Escríbeles un bonito mensaje de fin de año. Se abre el 31 de diciembre.',
    image: `${origin}/assets/og/og-buzon-${buzonId}.jpg`,
    url: `${origin}/${board.slug}`,
  });

  const response = withSecurityHeaders(
    new Response(injectMeta(html, meta), {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': OG_HTML_CACHE_TTL,
      },
    })
  );

  if (cache && ctx?.waitUntil) {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  } else if (cache) {
    await cache.put(cacheKey, response.clone());
  }

  return response;
}
