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
  saveMyBoard,
  setText,
  shareWhatsAppOrNative,
  showToast,
} from './shared/dom.js';

const MAX_VISIBLE_ENVELOPES = 18;
const MAX_PUBLIC_ENVELOPES = 14;
const SHARE_CAPTION = 'Déjame una cartita en mi buzón, las abriremos el 31 de diciembre';

const state = {
  slug: '',
  privateKey: '',
  board: null,
  publicUrl: '',
  submissionsCloseAt: null,
  unlockAt: null,
  selectedCartaId: 1,
  publicSobres: [],
  messages: [],
  activeIndex: -1,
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
  setText('live-letter-body', texto);
  setText('live-letter-author', autor ? `Con cariño, ${autor}` : '');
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
        return;
      }

      form.classList.add('hidden');
      const outerCta = document.getElementById('public-create-cta');
      if (outerCta) outerCta.classList.add('hidden');
      const sentCartaId = state.selectedCartaId;
      setText(
        'sent-desc',
        `Tu mensaje para ${state.board.nombre_negocio} quedó guardado en el buzón y se abrirá el 31 de diciembre.`
      );
      document.getElementById('sent-view').classList.remove('hidden');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      // Tras deslizarse en la rendija (~950ms), la carta nueva cae del cielo al pie del buzón
      setTimeout(() => {
        state.publicSobres.push(sentCartaId);
        renderPublicEnvelopeFoot(state.publicSobres, { animateOnlyLast: true });
      }, 950);
    } catch {
      showPublicError('Sin conexión. Revisa tu internet e intenta nuevamente.');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Enviar mi carta';
    }
  });
}

function deterministicPublicRotation(index, seed) {
  const x = Math.sin((index + 1) * 12.9898 + seed * 78.233) * 43758.5453;
  const frac = x - Math.floor(x);
  return (frac * 14 - 7).toFixed(1);
}

function renderPublicEnvelopeFoot(sobres, options = {}) {
  const foot = document.getElementById('public-envelope-foot');
  if (!foot) return;
  clearNode(foot);

  const { animateOnlyLast = false } = options;
  const safeList = Array.isArray(sobres) ? sobres : [];
  const maxClientVisible = Math.max(0, MAX_PUBLIC_ENVELOPES - 1);
  const visible = safeList.slice(-maxClientVisible);
  const totalSeed = visible.length + 1;

  // Sobre especial de Focuz siempre al frente; tope total de 14 sobres (7 y 7) sin texto contador
  const focuzEnv = el('div', {
    className: `mini-envelope env-focuz${animateOnlyLast ? '' : ' is-dropping'}`,
    'aria-hidden': 'true',
  });
  focuzEnv.style.setProperty('--rot', `${deterministicPublicRotation(0, totalSeed)}deg`);
  if (!animateOnlyLast) focuzEnv.style.animationDelay = '50ms';
  foot.appendChild(focuzEnv);

  visible.forEach((cartaId, idx) => {
    const safeId = Math.min(MAX_CARTA_ID, Math.max(1, Number(cartaId) || 1));
    const isLast = idx === visible.length - 1;
    let animClass = '';
    if (animateOnlyLast) {
      if (isLast) animClass = ' is-sky-drop';
    } else {
      animClass = ' is-dropping';
    }
    const env = el('div', {
      className: `mini-envelope env-carta-${safeId}${animClass}`,
      'aria-hidden': 'true',
    });
    env.style.setProperty('--rot', `${deterministicPublicRotation(idx + 1, totalSeed)}deg`);
    if (!animateOnlyLast) {
      env.style.animationDelay = `${Math.min(50 + (idx + 1) * 55, 750)}ms`;
    }
    foot.appendChild(env);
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
    state.publicSobres = Array.isArray(data.sobres) ? [...data.sobres] : [];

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

    renderPublicEnvelopeFoot(state.publicSobres);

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
    }

    showView('public-view');
  } catch {
    showErrorState('Error de conexión', 'No pudimos cargar este buzón. Intenta recargar la página.');
  }
}

/* ================= VISTA PRIVADA DEL DUEÑO ================= */

function deterministicRotation(index, seed) {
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

function buildFocuzCard(board) {
  return {
    id: 'focuz-2027',
    isFocuz: true,
    autor: 'Focuz ✨',
    texto: `Este 2027 te deseamos de corazón mucho éxito en tu emprendimiento, porque ${board.nombre_negocio} va a ser parte de un gran año lleno de clientes felices y muchas ventas.`,
  };
}

function renderMailboxPile(sobres, clientTotal, unlocked) {
  const interior = document.getElementById('mailbox-interior');
  const pile = document.getElementById('envelope-pile');
  const badge = document.getElementById('pile-total-badge');
  const hint = document.getElementById('open-mailbox-hint');
  clearNode(pile);

  const totalWithFocuz = clientTotal + 1;

  // Siempre mostrar primero el sobre especial de Focuz (turquesa #14B8A6 + dorado)
  const focuzEnv = el('div', {
    className: 'pile-envelope env-focuz is-dropping',
    'aria-label': 'Carta especial de Focuz',
  });
  focuzEnv.style.setProperty('--rot', `${deterministicRotation(0, totalWithFocuz)}deg`);
  focuzEnv.style.animationDelay = '60ms';
  pile.appendChild(focuzEnv);

  const maxClientVisible = Math.max(0, MAX_VISIBLE_ENVELOPES - 1);
  const visible = sobres.slice(-maxClientVisible);
  const hiddenCount = Math.max(0, clientTotal - visible.length);

  visible.forEach((cartaId, idx) => {
    const safeId = Math.min(MAX_CARTA_ID, Math.max(1, Number(cartaId) || 1));
    const env = el('div', {
      className: `pile-envelope env-carta-${safeId} is-dropping`,
      'aria-label': 'Sobre recibido',
    });
    env.style.setProperty('--rot', `${deterministicRotation(idx + 1, totalWithFocuz)}deg`);
    env.style.animationDelay = `${Math.min(60 + (idx + 1) * 85, 1100)}ms`;
    pile.appendChild(env);
  });

  if (hiddenCount > 0) {
    badge.textContent = `+${hiddenCount} cartas más al fondo · Total: ${totalWithFocuz}`;
  } else {
    badge.textContent = `Total: ${totalWithFocuz} ${totalWithFocuz === 1 ? 'carta' : 'cartas'}`;
  }
  badge.classList.remove('hidden');

  if (unlocked) {
    interior.classList.add('is-unlocked');
    interior.setAttribute('role', 'button');
    interior.setAttribute('tabindex', '0');
    interior.setAttribute('aria-label', 'Abrir tus cartas');
    hint.classList.remove('hidden');
  } else {
    interior.classList.remove('is-unlocked');
    interior.removeAttribute('role');
    interior.removeAttribute('tabindex');
    interior.removeAttribute('aria-label');
    hint.classList.add('hidden');
  }
}

function updateStoryNavButtons() {
  const prevBtn = document.getElementById('story-prev-btn');
  const nextBtn = document.getElementById('story-next-btn');
  const counter = document.getElementById('story-counter');
  const total = state.messages.length;
  prevBtn.disabled = total <= 1 || state.activeIndex <= 0;
  nextBtn.disabled = total <= 1 || state.activeIndex >= total - 1;
  if (counter) {
    counter.textContent = `${state.activeIndex + 1} / ${total}`;
  }
}

function openStoryModal(index) {
  if (index < 0 || index >= state.messages.length) return;
  state.activeIndex = index;
  const msg = state.messages[index];

  const modal = document.getElementById('story-modal');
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

  const frame = document.getElementById('story-frame');
  const card = document.getElementById('story-letter-card');
  frame.className = 'story-frame';

  if (msg.isFocuz) {
    card.className = 'letter-card carta-focuz';
    setText('story-letter-tag', 'Mensaje especial · 2027');
    setText('story-letter-body', msg.texto);
    setText('story-letter-author', '— Con cariño, Focuz ✨');
  } else {
    const style = getLetterStyle(msg.carta_id);
    if (style.isImage) {
      frame.classList.add(`story-full-carta-${style.id}`);
      if (style.isDark) frame.classList.add('story-dark-card');
    }
    card.className = `letter-card carta-${style.id}${style.isImage ? ' carta-img' : ''}`;
    setText('story-letter-tag', style.tag);
    setText('story-letter-body', msg.texto);
    setText('story-letter-author', `— ${msg.autor}`);
  }

  // Reiniciar animación suave al cambiar de carta
  void card.offsetWidth;
  card.classList.add('story-card-animate');

  updateStoryNavButtons();
}

function closeStoryModal() {
  document.getElementById('story-modal').classList.add('hidden');
  document.getElementById('story-frame').className = 'story-frame';
  state.activeIndex = -1;
}

function bindPrivateControls(unlocked) {
  const copyBtn = document.getElementById('owner-copy-public-btn');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const ok = await copyToClipboard(state.publicUrl);
      showToast(ok ? '¡Link público copiado!' : 'Copia el enlace manualmente');
    });
  }

  const shareBtn = document.getElementById('owner-share-public-btn');
  if (shareBtn) {
    shareBtn.addEventListener('click', async () => {
      await shareWhatsAppOrNative({
        title: `Buzón de ${state.board.nombre_negocio}`,
        text: SHARE_CAPTION,
        url: state.publicUrl,
      });
    });
  }

  if (unlocked) {
    const interior = document.getElementById('mailbox-interior');
    const openFirst = () => {
      if (state.messages.length > 0) openStoryModal(0);
    };
    interior.addEventListener('click', openFirst);
    interior.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        openFirst();
      }
    });
  }

  document.getElementById('story-prev-btn').addEventListener('click', () => {
    if (state.activeIndex > 0) {
      openStoryModal(state.activeIndex - 1);
    }
  });

  document.getElementById('story-next-btn').addEventListener('click', () => {
    if (state.activeIndex < state.messages.length - 1) {
      openStoryModal(state.activeIndex + 1);
    }
  });

  document.getElementById('story-close-btn').addEventListener('click', () => {
    closeStoryModal();
  });

  document.addEventListener('keydown', (ev) => {
    const modal = document.getElementById('story-modal');
    if (!modal || modal.classList.contains('hidden')) return;
    if (ev.key === 'Escape') closeStoryModal();
    else if (ev.key === 'ArrowLeft' && state.activeIndex > 0) {
      openStoryModal(state.activeIndex - 1);
    } else if (ev.key === 'ArrowRight' && state.activeIndex < state.messages.length - 1) {
      openStoryModal(state.activeIndex + 1);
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

    saveMyBoard({
      slug: state.slug,
      nombre: data.board.nombre_negocio || state.slug,
      privateUrl: `${window.location.origin}/${encodeURIComponent(state.slug)}?k=${encodeURIComponent(state.privateKey)}`,
    });

    applyBoardVisuals(data.board);
    setText(
      'private-greeting',
      `Hola ${data.board.dueno_nombre}, así va el buzón de ${data.board.nombre_negocio}`
    );

    const subtitleEl = document.getElementById('private-subtitle');
    const countdownEl = document.getElementById('countdown-grid');
    const newYearEl = document.getElementById('new-year-banner');
    const shareCardEl = document.getElementById('owner-share-card');

    if (!data.unlocked) {
      const clientTotal = Number(data.total || 0);
      const totalWithFocuz = clientTotal + 1;
      subtitleEl.classList.remove('hidden');
      setText(
        'private-subtitle',
        `Llevas ${totalWithFocuz} ${totalWithFocuz === 1 ? 'carta recibida' : 'cartas recibidas'}. Las cartas se desbloquean el 31 de diciembre.`
      );
      countdownEl.classList.remove('hidden');
      newYearEl.classList.add('hidden');
      shareCardEl.classList.remove('hidden');
      renderMailboxPile(Array.isArray(data.sobres) ? data.sobres : [], clientTotal, false);
      startCountdown(data.unlockAt, data.serverNow);
      bindPrivateControls(false);
    } else {
      const clientMsgs = Array.isArray(data.messages) ? data.messages : [];
      // Siempre #1 la carta de Focuz, luego las de clientes de la última recibida a la primera (API ya viene DESC)
      state.messages = [buildFocuzCard(data.board), ...clientMsgs];
      subtitleEl.textContent = '';
      subtitleEl.classList.add('hidden');
      countdownEl.classList.remove('hidden');
      setText('cd-days', '00');
      setText('cd-hours', '00');
      setText('cd-mins', '00');
      setText('cd-secs', '00');
      newYearEl.classList.remove('hidden');
      shareCardEl.classList.add('hidden');
      renderMailboxPile(
        clientMsgs.map((m) => m.carta_id),
        clientMsgs.length,
        true
      );
      bindPrivateControls(true);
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
