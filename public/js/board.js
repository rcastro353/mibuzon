import {
  getInitials,
  getLetterStyle,
  getMailboxConfig,
  LETTER_STYLES,
  MAX_CARTA_ID,
} from './shared/config.js';
import { applyBrandThemeToDocument } from './shared/color.js';
import {
  clearNode,
  copyToClipboard,
  el,
  mountTurnstile,
  setText,
  shareWhatsAppOrNative,
  showToast,
  storageGet,
  storageSet,
} from './shared/dom.js';

const MAX_VISIBLE_ENVELOPES = 18;

const state = {
  slug: '',
  privateKey: '',
  board: null,
  publicUrl: '',
  submissionsCloseAt: null,
  unlockAt: null,
  selectedCartaId: 1,
  turnstileSiteKey: '',
  turnstileHandle: null,
  messages: [],
  activeMessage: null,
  countdownTimer: null,
};

function parseRoute() {
  const path = window.location.pathname.replace(/^\/+|\/+$/g, '');
  const params = new URLSearchParams(window.location.search);
  state.slug = path.toLowerCase();
  state.privateKey = (params.get('k') || '').trim();
}

function showView(id) {
  for (const viewId of ['loading-view', 'error-view', 'public-view', 'private-view']) {
    document.getElementById(viewId).classList.toggle('hidden', viewId !== id);
  }
}

function showErrorState(title, desc) {
  setText('error-title', title);
  setText('error-desc', desc);
  showView('error-view');
}

function applyBoardVisuals(board) {
  const theme = applyBrandThemeToDocument(board.color_hex || '#FFFFFF');
  const stage = document.getElementById('public-stage');
  if (stage) stage.classList.toggle('is-light-brand', theme.isLightBrand);
}

/* ================= VISTA PÚBLICA ================= */

function renderCartaGrid() {
  const grid = document.getElementById('carta-grid');
  clearNode(grid);
  for (const style of LETTER_STYLES) {
    const btn = el(
      'button',
      {
        type: 'button',
        role: 'radio',
        'aria-checked': String(state.selectedCartaId === style.id),
        className: `carta-thumb${state.selectedCartaId === style.id ? ' is-active' : ''}`,
        onClick: () => {
          state.selectedCartaId = style.id;
          renderCartaGrid();
          updateLiveLetterPreview();
        },
      },
      [
        style.isImage
          ? el('img', {
              className: 'carta-swatch-img',
              src: style.thumb || style.image,
              alt: style.label,
              loading: 'lazy',
            })
          : el('span', { className: `carta-swatch carta-${style.id}` }),
        el('span', { text: style.label }),
      ]
    );
    grid.appendChild(btn);
  }
}

function updateLiveLetterPreview() {
  const style = getLetterStyle(state.selectedCartaId);
  const card = document.getElementById('live-letter-card');
  card.className = `letter-card carta-${style.id}${style.isImage ? ' carta-img' : ''}`;

  const texto = document.getElementById('msg-texto').value.trim();
  const autor = document.getElementById('msg-autor').value.trim();

  setText('live-letter-tag', style.tag);
  setText('live-letter-body', texto || 'Tu mensaje aparecerá aquí mientras escribes...');
  setText('live-letter-author', `Con cariño, ${autor || 'Tu nombre'}`);
}

function showPublicError(msg) {
  const box = document.getElementById('msg-error');
  if (!msg) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

function bindPublicForm() {
  const autorInput = document.getElementById('msg-autor');
  const autorCounter = document.getElementById('autor-counter');
  const textoInput = document.getElementById('msg-texto');
  const textoCounter = document.getElementById('texto-counter');
  const form = document.getElementById('message-form');
  const submitBtn = document.getElementById('msg-submit');

  const syncCounters = () => {
    autorCounter.textContent = `${autorInput.value.length}/30`;
    autorCounter.classList.toggle('near-limit', autorInput.value.length >= 26);
    textoCounter.textContent = `${textoInput.value.length}/350`;
    textoCounter.classList.toggle('near-limit', textoInput.value.length >= 320);
  };

  autorInput.addEventListener('input', () => {
    syncCounters();
    updateLiveLetterPreview();
  });
  textoInput.addEventListener('input', () => {
    syncCounters();
    updateLiveLetterPreview();
  });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    showPublicError('');

    const autor = autorInput.value.trim();
    const texto = textoInput.value.trim();
    if (!autor) {
      showPublicError('Por favor escribe tu nombre para firmar tu carta.');
      autorInput.focus();
      return;
    }
    if (!texto) {
      showPublicError('Por favor escribe un mensaje antes de enviar.');
      textoInput.focus();
      return;
    }

    const token = state.turnstileHandle ? state.turnstileHandle.getToken() : '';
    if (state.turnstileSiteKey && !token) {
      showPublicError('Completa la verificación de seguridad antes de enviar tu carta.');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Enviando...';

    try {
      const res = await fetch(`/api/boards/${encodeURIComponent(state.slug)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          autor,
          texto,
          carta_id: state.selectedCartaId,
          turnstile_token: token,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.full) {
          form.classList.add('hidden');
          document.getElementById('full-banner').classList.remove('hidden');
          window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
        showPublicError(data.error || 'No pudimos enviar tu carta. Intenta nuevamente.');
        if (state.turnstileHandle) state.turnstileHandle.reset();
        return;
      }

      form.classList.add('hidden');
      setText(
        'sent-desc',
        `Tu mensaje para ${state.board.nombre_negocio} quedó guardado en el buzón y se abrirá el 31 de diciembre.`
      );
      document.getElementById('sent-view').classList.remove('hidden');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      showPublicError('Sin conexión. Revisa tu internet e intenta nuevamente.');
      if (state.turnstileHandle) state.turnstileHandle.reset();
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Enviar mi carta';
    }
  });

  document.getElementById('send-another-btn').addEventListener('click', () => {
    form.reset();
    state.selectedCartaId = 1;
    syncCounters();
    renderCartaGrid();
    updateLiveLetterPreview();
    showPublicError('');
    if (state.turnstileHandle) state.turnstileHandle.reset();
    document.getElementById('sent-view').classList.add('hidden');
    form.classList.remove('hidden');
  });
}

async function initPublicView() {
  try {
    const res = await fetch(`/api/boards/${encodeURIComponent(state.slug)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.board) {
      showErrorState(
        'No encontramos este buzón',
        'Revisa que el enlace esté bien escrito o crea tu propio buzón gratis.'
      );
      return;
    }

    state.board = data.board;
    state.submissionsCloseAt = data.submissionsCloseAt;
    state.unlockAt = data.unlockAt;
    state.turnstileSiteKey = data.turnstileSiteKey || '';

    applyBoardVisuals(data.board);
    const mbConfig = getMailboxConfig(data.board.buzon_id);
    document.getElementById('public-mailbox-img').src = mbConfig.src;
    setText('public-business-name', data.board.nombre_negocio);

    const plaque = document.getElementById('public-plaque');
    plaque.className = `mailbox-plaque shape-${data.board.logo_forma || 'circulo'}`;
    plaque.style.setProperty('--plaque-top', mbConfig.plaqueTop);
    const pImg = document.getElementById('public-plaque-img');
    const pInit = document.getElementById('public-plaque-initials');
    if (data.board.logo_data) {
      pImg.src = data.board.logo_data;
      pImg.classList.remove('hidden');
      pInit.classList.add('hidden');
    } else {
      pImg.classList.add('hidden');
      pInit.classList.remove('hidden');
      pInit.textContent = getInitials(data.board.nombre_negocio);
    }

    const closeAtMs = Date.parse(state.submissionsCloseAt || '');
    const isClosed = Number.isFinite(closeAtMs) && Date.now() >= closeAtMs;

    if (isClosed) {
      document.getElementById('closed-banner').classList.remove('hidden');
      document.getElementById('message-form').classList.add('hidden');
    } else if (data.isFull) {
      document.getElementById('full-banner').classList.remove('hidden');
      document.getElementById('message-form').classList.add('hidden');
    } else {
      renderCartaGrid();
      updateLiveLetterPreview();
      bindPublicForm();
      if (state.turnstileSiteKey) {
        state.turnstileHandle = await mountTurnstile(
          document.getElementById('msg-turnstile'),
          state.turnstileSiteKey
        );
      }
    }

    showView('public-view');
  } catch {
    showErrorState('Error de conexión', 'No pudimos cargar este buzón. Intenta recargar la página.');
  }
}

/* ================= VISTA PRIVADA DEL DUEÑO ================= */

function deterministicRotation(index, seed) {
  // Rotación orgánica determinista entre -6deg y +6deg
  const x = Math.sin((index + 1) * 12.9898 + seed * 78.233) * 43758.5453;
  const frac = x - Math.floor(x);
  return (frac * 12 - 6).toFixed(1);
}

function startCountdown(targetIso, initialServerIso) {
  if (state.countdownTimer) clearInterval(state.countdownTimer);
  const targetMs = Date.parse(targetIso);
  if (!Number.isFinite(targetMs)) return;

  const serverMs = Date.parse(initialServerIso || '') || Date.now();
  const clockOffset = serverMs - Date.now();

  const update = () => {
    const now = Date.now() + clockOffset;
    let diff = Math.max(0, targetMs - now);

    const days = Math.floor(diff / 86400000);
    diff -= days * 86400000;
    const hours = Math.floor(diff / 3600000);
    diff -= hours * 3600000;
    const mins = Math.floor(diff / 60000);
    diff -= mins * 60000;
    const secs = Math.floor(diff / 1000);

    setText('cd-days', String(days).padStart(2, '0'));
    setText('cd-hours', String(hours).padStart(2, '0'));
    setText('cd-mins', String(mins).padStart(2, '0'));
    setText('cd-secs', String(secs).padStart(2, '0'));

    if (targetMs - now <= 0) {
      clearInterval(state.countdownTimer);
      window.location.reload();
    }
  };

  update();
  state.countdownTimer = setInterval(update, 1000);
}

function renderLockedPile(sobres, total) {
  const pile = document.getElementById('envelope-pile');
  const badge = document.getElementById('pile-total-badge');
  clearNode(pile);

  if (!total || sobres.length === 0) {
    pile.appendChild(
      el('div', {
        className: 'mailbox-interior-empty',
        text: 'Tu buzón aún está esperando la primera carta. Comparte tu link público en Instagram o WhatsApp.',
      })
    );
    badge.classList.add('hidden');
    return;
  }

  const seenKey = `mibuzon_seen_${state.slug}`;
  const prevSeen = Number.parseInt(storageGet(seenKey, '0'), 10) || 0;
  const newCount = Math.max(0, total - prevSeen);

  const visible = sobres.slice(-MAX_VISIBLE_ENVELOPES);
  const hiddenCount = Math.max(0, total - visible.length);

  visible.forEach((cartaId, idx) => {
    const safeId = Math.min(MAX_CARTA_ID, Math.max(1, Number(cartaId) || 1));
    const isNew = newCount > 0 && idx >= visible.length - newCount;
    const env = el('div', {
      className: `pile-envelope env-carta-${safeId}${isNew ? ' is-new' : ''}`,
      'aria-label': `Sobre recibido`,
    });
    env.style.setProperty('--rot', `${deterministicRotation(idx, total)}deg`);
    if (isNew) {
      env.style.animationDelay = `${Math.min(idx * 55, 600)}ms`;
    }
    pile.appendChild(env);
  });

  if (hiddenCount > 0) {
    badge.textContent = `+${hiddenCount} cartas más al fondo · Total: ${total}`;
    badge.classList.remove('hidden');
  } else {
    badge.textContent = `Total: ${total} ${total === 1 ? 'carta' : 'cartas'}`;
    badge.classList.remove('hidden');
  }

  storageSet(seenKey, String(total));
}

function openStoryModal(msg) {
  state.activeMessage = msg;
  const modal = document.getElementById('story-modal');
  modal.classList.remove('clean-mode');
  modal.classList.remove('hidden');

  const chip = document.getElementById('story-logo-chip');
  chip.className = `story-logo-chip shape-${state.board.logo_forma || 'circulo'}`;
  const sImg = document.getElementById('story-logo-img');
  const sInit = document.getElementById('story-logo-initials');
  if (state.board.logo_data) {
    sImg.src = state.board.logo_data;
    sImg.classList.remove('hidden');
    sInit.classList.add('hidden');
  } else {
    sImg.classList.add('hidden');
    sInit.classList.remove('hidden');
    sInit.textContent = getInitials(state.board.nombre_negocio);
  }
  setText('story-biz-name', state.board.nombre_negocio);

  const style = getLetterStyle(msg.carta_id);
  const frame = document.getElementById('story-frame');
  frame.className = 'story-frame';
  if (style.isImage) {
    frame.classList.add(`story-full-carta-${style.id}`);
    if (style.isDark) frame.classList.add('story-dark-card');
  }

  const card = document.getElementById('story-letter-card');
  card.className = `letter-card carta-${style.id}${style.isImage ? ' carta-img' : ''}`;
  setText('story-letter-tag', style.tag);
  setText('story-letter-body', msg.texto);
  setText('story-letter-author', `— ${msg.autor}`);

  setText('story-clean-btn', 'Modo limpio');
}

function closeStoryModal() {
  document.getElementById('story-modal').classList.add('hidden');
  document.getElementById('story-modal').classList.remove('clean-mode');
  document.getElementById('story-frame').className = 'story-frame';
  state.activeMessage = null;
}

function renderUnlockedList() {
  const list = document.getElementById('unlocked-list');
  clearNode(list);
  const count = state.messages.length;
  setText(
    'unlocked-count-title',
    count === 0
      ? 'No hay cartas visibles en este momento'
      : `Tienes ${count} ${count === 1 ? 'carta desbloqueada' : 'cartas desbloqueadas'}`
  );

  for (const msg of state.messages) {
    const style = getLetterStyle(msg.carta_id);
    const btn = el(
      'button',
      {
        type: 'button',
        className: 'unlocked-item',
        onClick: () => openStoryModal(msg),
      },
      [
        el(
          'article',
          { className: `letter-card carta-${style.id}${style.isImage ? ' carta-img' : ''}` },
          [
          el('div', { className: 'letter-tag', text: style.tag }),
          el('p', { className: 'letter-body', text: msg.texto }),
          el('div', { className: 'letter-footer' }, [
            el('span', { className: 'letter-author', text: `— ${msg.autor}` }),
            el('span', { className: 'small', text: 'Abrir 9:16 →' }),
          ]),
        ]),
      ]
    );
    list.appendChild(btn);
  }
}

function bindPrivateControls() {
  document.getElementById('owner-copy-public-btn').addEventListener('click', async () => {
    const ok = await copyToClipboard(state.publicUrl);
    showToast(ok ? '¡Link público copiado!' : 'Copia el enlace manualmente');
  });

  document.getElementById('owner-share-public-btn').addEventListener('click', async () => {
    const text = `Déjame una carta con tu nombre en el buzón de fin de año de ${state.board.nombre_negocio} ✉️ Las abro el 31 de diciembre:`;
    await shareWhatsAppOrNative({
      title: `Buzón de ${state.board.nombre_negocio}`,
      text,
      url: state.publicUrl,
    });
  });

  const modal = document.getElementById('story-modal');
  const cleanBtn = document.getElementById('story-clean-btn');
  const toggleClean = () => {
    const clean = modal.classList.toggle('clean-mode');
    cleanBtn.textContent = clean ? 'Mostrar controles' : 'Modo limpio';
    if (clean) showToast('Toca la pantalla para volver a mostrar los botones');
  };

  cleanBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    toggleClean();
  });

  document.getElementById('story-frame').addEventListener('click', () => {
    if (modal.classList.contains('clean-mode')) {
      toggleClean();
    } else {
      toggleClean();
    }
  });

  document.getElementById('story-close-btn').addEventListener('click', (ev) => {
    ev.stopPropagation();
    closeStoryModal();
  });

  document.getElementById('story-hide-msg-btn').addEventListener('click', async (ev) => {
    ev.stopPropagation();
    const target = state.activeMessage;
    if (!target) return;
    const hideBtn = ev.currentTarget;
    hideBtn.disabled = true;
    hideBtn.textContent = 'Ocultando...';

    try {
      const res = await fetch(
        `/api/boards/${encodeURIComponent(state.slug)}/messages/${encodeURIComponent(target.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-Board-Key': state.privateKey,
          },
          body: JSON.stringify({ estado: 'oculto' }),
        }
      );
      if (!res.ok) {
        showToast('No pudimos ocultar la carta.');
        return;
      }
      state.messages = state.messages.filter((m) => m.id !== target.id);
      closeStoryModal();
      renderUnlockedList();
      showToast('Carta ocultada');
    } catch {
      showToast('Error de conexión al ocultar la carta.');
    } finally {
      hideBtn.disabled = false;
      hideBtn.textContent = 'Ocultar esta carta';
    }
  });
}

async function initPrivateView() {
  try {
    const res = await fetch(`/api/boards/${encodeURIComponent(state.slug)}/private`, {
      cache: 'no-store',
      headers: { 'X-Board-Key': state.privateKey },
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 403) {
      showErrorState(
        'Enlace privado inválido',
        'La clave de acceso no coincide con este buzón. Verifica que hayas copiado el enlace completo.'
      );
      return;
    }
    if (!res.ok || !data.board) {
      showErrorState('No encontramos este buzón', data.error || 'Verifica el enlace e intenta de nuevo.');
      return;
    }

    state.board = data.board;
    state.publicUrl = data.publicUrl || `${window.location.origin}/${state.slug}`;
    state.unlockAt = data.unlockAt;

    applyBoardVisuals(data.board);
    setText(
      'private-greeting',
      `Hola ${data.board.dueno_nombre}, así va el buzón de ${data.board.nombre_negocio}`
    );
    bindPrivateControls();

    if (!data.unlocked) {
      const total = Number(data.total || 0);
      setText(
        'private-subtitle',
        `Llevas ${total} ${total === 1 ? 'carta recibida' : 'cartas recibidas'}. Las letras se desbloquean el 31 de diciembre.`
      );
      document.getElementById('locked-panel').classList.remove('hidden');
      renderLockedPile(Array.isArray(data.sobres) ? data.sobres : [], total);
      startCountdown(data.unlockAt, data.serverNow);
    } else {
      state.messages = Array.isArray(data.messages) ? data.messages : [];
      setText(
        'private-subtitle',
        'Tus cartas de fin de año ya están abiertas y listas para compartir en Historias o Estados.'
      );
      document.getElementById('unlocked-panel').classList.remove('hidden');
      renderUnlockedList();
    }

    showView('private-view');
  } catch {
    showErrorState('Error de conexión', 'No pudimos validar tu buzón privado. Intenta nuevamente.');
  }
}

async function init() {
  parseRoute();
  if (!state.slug) {
    window.location.replace('/');
    return;
  }
  if (state.privateKey) {
    await initPrivateView();
  } else {
    await initPublicView();
  }
}

init();
