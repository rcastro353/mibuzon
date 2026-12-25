import { isLocalhost } from './security.js';

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export function isDevBypassAllowed(env, requestUrl) {
  const hasSiteKey = Boolean(String(env?.TURNSTILE_SITE_KEY ?? '').trim());
  const hasSecret = Boolean(String(env?.TURNSTILE_SECRET_KEY ?? '').trim());
  if (hasSiteKey || hasSecret) return false;
  return isLocalhost(requestUrl) || String(env?.ALLOW_DEV_TURNSTILE_BYPASS ?? '') === 'true';
}

/**
 * Valida el token de Cloudflare Turnstile.
 * Solo permite bypass controlado en desarrollo local cuando no hay claves configuradas.
 */
export async function verifyTurnstile(token, ip, env, requestUrl) {
  const secret = String(env?.TURNSTILE_SECRET_KEY ?? '').trim();

  if (!secret) {
    if (isDevBypassAllowed(env, requestUrl)) {
      return { ok: true, bypassed: true };
    }
    return {
      ok: false,
      status: 503,
      error: 'La verificación de seguridad no está configurada en el servidor.',
    };
  }

  const trimmedToken = String(token ?? '').trim();
  if (!trimmedToken) {
    return {
      ok: false,
      status: 400,
      error: 'Por favor completa la verificación de seguridad antes de continuar.',
    };
  }

  try {
    const form = new FormData();
    form.append('secret', secret);
    form.append('response', trimmedToken);
    if (ip) form.append('remoteip', ip);

    const res = await fetch(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      body: form,
    });
    if (!res.ok) {
      return {
        ok: false,
        status: 502,
        error: 'No pudimos verificar el control anti-bots. Intenta nuevamente.',
      };
    }
    const result = await res.json();
    if (result && result.success === true) {
      return { ok: true };
    }
    return {
      ok: false,
      status: 400,
      error: 'La verificación anti-bots expiró o falló. Intenta nuevamente.',
    };
  } catch {
    return {
      ok: false,
      status: 502,
      error: 'No pudimos conectar con el servicio de verificación. Intenta nuevamente.',
    };
  }
}
