/**
 * Helpers seguros para DOM (NUNCA usar innerHTML con datos de usuario).
 */

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'className') {
      node.className = String(value);
    } else if (key === 'text') {
      node.textContent = String(value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === 'dataset' && typeof value === 'object') {
      for (const [dk, dv] of Object.entries(value)) {
        node.dataset[dk] = String(dv);
      }
    } else {
      node.setAttribute(key, value === true ? '' : String(value));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

export function clearNode(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

export function setText(idOrNode, text) {
  const node = typeof idOrNode === 'string' ? document.getElementById(idOrNode) : idOrNode;
  if (node) node.textContent = String(text ?? '');
}

let toastTimer = null;
export function showToast(message) {
  let toast = document.getElementById('toast-el');
  if (!toast) {
    toast = el('div', { id: 'toast-el', className: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(toast);
  }
  toast.textContent = String(message);
  toast.classList.add('is-visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
  }, 2400);
}

/**
 * Copia texto al portapapeles con fallback para WebViews de Instagram/WhatsApp.
 */
export async function copyToClipboard(text) {
  const value = String(text ?? '');
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Continuar con fallback execCommand
  }

  try {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    area.style.top = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    area.setSelectionRange(0, value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function buildWhatsAppUrl(text) {
  return `https://wa.me/?text=${encodeURIComponent(String(text ?? ''))}`;
}

export async function shareWhatsAppOrNative({ title, text, url }) {
  const combined = url ? `${text}\n${url}` : text;
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return true;
    } catch (err) {
      if (err && err.name === 'AbortError') return false;
      // Fallback a WhatsApp si falla Web Share API en WebView
    }
  }
  window.open(buildWhatsAppUrl(combined), '_blank', 'noopener,noreferrer');
  return true;
}

export function storageGet(key, fallback = null) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : raw;
  } catch {
    return fallback;
  }
}

export function storageSet(key, value) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Ignorar en navegadores restringidos
  }
}

const SAVED_BOARDS_KEY = 'mibuzon_saved_boards_v1';
const MAX_SAVED_BOARDS = 5;

function isSafeBoardUrl(url) {
  return typeof url === 'string' && /^(https?:\/\/|\/)/.test(url.trim());
}

export function getSavedBoards() {
  const raw = storageGet(SAVED_BOARDS_KEY, '');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item) =>
          item &&
          typeof item.slug === 'string' &&
          item.slug.trim() &&
          typeof item.nombre === 'string' &&
          isSafeBoardUrl(item.privateUrl)
      )
      .slice(0, MAX_SAVED_BOARDS);
  } catch {
    return [];
  }
}

export function saveMyBoard({ slug, nombre, privateUrl }) {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  const cleanName = String(nombre || cleanSlug).trim();
  const cleanUrl = String(privateUrl || '').trim();
  if (!cleanSlug || !isSafeBoardUrl(cleanUrl)) return;

  const existing = getSavedBoards().filter((item) => item.slug !== cleanSlug);
  const updated = [{ slug: cleanSlug, nombre: cleanName, privateUrl: cleanUrl }, ...existing].slice(
    0,
    MAX_SAVED_BOARDS
  );
  storageSet(SAVED_BOARDS_KEY, JSON.stringify(updated));
}

export function removeSavedBoard(slug) {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  const updated = getSavedBoards().filter((item) => item.slug !== cleanSlug);
  storageSet(SAVED_BOARDS_KEY, JSON.stringify(updated));
}

let turnstileScriptPromise = null;
function loadTurnstileScript() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(window.turnstile);
    script.onerror = () => reject(new Error('No se pudo cargar Turnstile'));
    document.head.appendChild(script);
  });
  return turnstileScriptPromise;
}

export async function mountTurnstile(container, siteKey, onToken) {
  if (!container || !siteKey) {
    return {
      getToken: () => '',
      reset: () => {},
    };
  }

  let latestToken = '';
  let widgetId = null;

  try {
    const turnstile = await loadTurnstileScript();
    clearNode(container);
    widgetId = turnstile.render(container, {
      sitekey: siteKey,
      theme: 'light',
      callback: (token) => {
        latestToken = token || '';
        if (onToken) onToken(latestToken);
      },
      'expired-callback': () => {
        latestToken = '';
        if (onToken) onToken('');
      },
      'error-callback': () => {
        latestToken = '';
        if (onToken) onToken('');
      },
    });
  } catch {
    container.appendChild(
      el('p', {
        className: 'small muted',
        text: 'No se pudo cargar el control de seguridad. Recarga la página.',
      })
    );
  }

  return {
    getToken: () => latestToken,
    reset: () => {
      latestToken = '';
      if (widgetId !== null && window.turnstile) {
        try {
          window.turnstile.reset(widgetId);
        } catch {
          // noop
        }
      }
    },
  };
}
