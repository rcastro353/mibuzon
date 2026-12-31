import {
  getInitials,
  getMailboxConfig,
  LOGO_SHAPES,
  MAILBOXES,
  SUGGESTED_COLORS,
} from './shared/config.js';
import {
  applyBrandThemeToDocument,
  hexToHsl,
  hslToHex,
  isValidHex,
  normalizeHex,
} from './shared/color.js';
import {
  buildWhatsAppUrl,
  clearNode,
  copyToClipboard,
  el,
  getSavedBoards,
  removeSavedBoard,
  saveMyBoard,
  setText,
  shareWhatsAppOrNative,
  showToast,
} from './shared/dom.js';
import { compressLogoFile } from './shared/image.js';

const DEFAULT_BUZON_ID = 7;
const SHARE_CAPTION = 'Déjame una cartita en mi buzón, las abriremos el 31 de diciembre';

const state = {
  dueno_nombre: '',
  nombre_negocio: '',
  logo_data: '',
  logo_forma: 'circulo',
  color_hex: '#FFFFFF',
  colorHsl: { h: 200, s: 72, l: 100 },
  buzon_id: DEFAULT_BUZON_ID,
  created: null,
};

function updateBrightnessTrack() {
  const slider = document.getElementById('brightness-slider');
  if (!slider) return;
  const { h, s } = state.colorHsl;
  const trackSat = s > 0 ? Math.max(40, s) : 0;
  slider.style.background = `linear-gradient(to right, hsl(${h}, ${trackSat}%, 10%) 0%, hsl(${h}, ${trackSat}%, 50%) 50%, #FFFFFF 100%)`;
}

function syncColorControlsFromHex(rawHex, { updateHexInput = true } = {}) {
  const hex = normalizeHex(rawHex, state.color_hex);
  state.color_hex = hex;

  const parsed = hexToHsl(hex);
  // Preservar el tono anterior cuando el color es acromático (blanco/negro/gris)
  state.colorHsl = {
    h: parsed.s === 0 ? state.colorHsl.h : parsed.h,
    s: parsed.s,
    l: parsed.l,
  };

  const previewBtn = document.getElementById('color-preview-btn');
  if (previewBtn) previewBtn.style.backgroundColor = hex;

  if (updateHexInput) {
    const hexInput = document.getElementById('color-hex');
    if (hexInput) hexInput.value = hex;
  }

  const hueSlider = document.getElementById('hue-slider');
  if (hueSlider) hueSlider.value = String(state.colorHsl.h);

  const brightSlider = document.getElementById('brightness-slider');
  if (brightSlider) brightSlider.value = String(Math.max(8, state.colorHsl.l));

  updateBrightnessTrack();
}

function updateLivePreview() {
  const theme = applyBrandThemeToDocument(state.color_hex);
  const stage = document.getElementById('preview-stage');
  stage.classList.toggle('is-light-brand', theme.isLightBrand);

  const previewBtn = document.getElementById('color-preview-btn');
  if (previewBtn) previewBtn.style.backgroundColor = normalizeHex(state.color_hex);

  const mbConfig = getMailboxConfig(state.buzon_id);
  const mbImg = document.getElementById('preview-mailbox-img');
  mbImg.src = mbConfig.src;

  const plaque = document.getElementById('preview-plaque');
  plaque.className = `mailbox-plaque shape-${state.logo_forma}`;
  plaque.style.setProperty('--plaque-top', mbConfig.plaqueTop);

  const plaqueImg = document.getElementById('preview-plaque-img');
  const plaqueInit = document.getElementById('preview-plaque-initials');
  if (state.logo_data) {
    plaqueImg.src = state.logo_data;
    plaqueImg.classList.remove('hidden');
    plaqueInit.classList.add('hidden');
  } else {
    plaqueImg.classList.add('hidden');
    plaqueInit.classList.remove('hidden');
    plaqueInit.textContent = getInitials(state.nombre_negocio);
  }

  setText(
    'preview-business-name',
    state.nombre_negocio.trim() || 'Tu emprendimiento'
  );

  document.querySelectorAll('#swatch-row .swatch').forEach((btn) => {
    btn.classList.toggle(
      'is-active',
      btn.dataset.hex === normalizeHex(state.color_hex)
    );
  });
}

function renderShapes() {
  const container = document.getElementById('shape-selector');
  clearNode(container);
  for (const shape of LOGO_SHAPES) {
    const btn = el(
      'button',
      {
        type: 'button',
        role: 'radio',
        'aria-checked': String(state.logo_forma === shape.id),
        className: `shape-option${state.logo_forma === shape.id ? ' is-active' : ''}`,
        onClick: () => {
          state.logo_forma = shape.id;
          renderShapes();
          updateLivePreview();
        },
      },
      [
        el('span', { className: `shape-icon ${shape.id}` }),
        el('span', { text: shape.label }),
      ]
    );
    container.appendChild(btn);
  }
}

function renderSwatches() {
  const row = document.getElementById('swatch-row');
  clearNode(row);
  for (const item of SUGGESTED_COLORS) {
    const btn = el('button', {
      type: 'button',
      className: 'swatch',
      title: item.label,
      'aria-label': `Color ${item.label}`,
      dataset: { hex: item.hex },
      onClick: () => {
        syncColorControlsFromHex(item.hex);
        updateLivePreview();
      },
    });
    btn.style.backgroundColor = item.hex;
    row.appendChild(btn);
  }
}

function renderMailboxes() {
  const grid = document.getElementById('buzon-grid');
  clearNode(grid);
  for (const mb of MAILBOXES) {
    const btn = el(
      'button',
      {
        type: 'button',
        role: 'radio',
        'aria-checked': String(state.buzon_id === mb.id),
        className: `buzon-thumb${state.buzon_id === mb.id ? ' is-active' : ''}`,
        onClick: () => {
          state.buzon_id = mb.id;
          renderMailboxes();
          updateLivePreview();
        },
      },
      [
        el('img', { src: mb.src, alt: mb.label, loading: 'lazy' }),
        el('span', { text: mb.label }),
      ]
    );
    grid.appendChild(btn);
  }
}

function showError(msg) {
  const box = document.getElementById('create-error');
  if (!msg) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

function updateCounter(inputEl, counterEl, max) {
  const len = inputEl.value.length;
  counterEl.textContent = `${len}/${max}`;
  counterEl.classList.toggle('near-limit', len >= max - 4);
}

function renderSavedBoards() {
  const card = document.getElementById('saved-boards-card');
  const titleEl = document.getElementById('saved-boards-title');
  const listEl = document.getElementById('saved-boards-list');
  if (!card || !titleEl || !listEl) return;

  const boards = getSavedBoards();
  if (boards.length === 0) {
    card.classList.add('hidden');
    clearNode(listEl);
    return;
  }

  titleEl.textContent =
    boards.length === 1 ? '📬 Tu buzón guardado' : '📬 Tus buzones guardados';
  clearNode(listEl);

  for (const b of boards) {
    const row = el('div', { className: 'saved-board-row' }, [
      el('span', { className: 'saved-board-name', text: b.nombre || b.slug }),
      el('div', { className: 'saved-board-actions' }, [
        el('a', {
          className: 'saved-board-open',
          href: b.privateUrl,
          text: 'Abrir',
        }),
        el('button', {
          type: 'button',
          className: 'saved-board-remove',
          'aria-label': `Quitar ${b.nombre || b.slug} de este dispositivo`,
          text: '✕',
          onClick: () => {
            removeSavedBoard(b.slug);
            renderSavedBoards();
          },
        }),
      ]),
    ]);
    listEl.appendChild(row);
  }

  card.classList.remove('hidden');
}

function showDeliveryView(result) {
  state.created = result;
  saveMyBoard({
    slug: result.slug,
    nombre: result.board?.nombre_negocio || result.slug,
    privateUrl: result.privateUrl,
  });
  const savedCard = document.getElementById('saved-boards-card');
  if (savedCard) savedCard.classList.add('hidden');
  document.getElementById('create-view').classList.add('hidden');
  document.getElementById('delivery-view').classList.remove('hidden');

  setText('delivery-title', `¡El buzón de ${result.board.nombre_negocio} está listo!`);
  setText('public-link-text', result.publicUrl);
  setText('private-link-text', result.privateUrl);

  const privateWaMsg = `🔐 Mi link PRIVADO del buzón de ${result.board.nombre_negocio} (NO compartir — lo abro el 31 de diciembre):\n${result.privateUrl}`;
  document.getElementById('save-private-wa-link').href = buildWhatsAppUrl(privateWaMsg);
  document.getElementById('open-private-btn').href = result.privateUrl;

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function bindEvents() {
  const duenoInput = document.getElementById('dueno-nombre');
  const duenoCounter = document.getElementById('dueno-counter');
  const bizInput = document.getElementById('nombre-negocio');
  const bizCounter = document.getElementById('negocio-counter');
  const logoInput = document.getElementById('logo-input');
  const logoClearBtn = document.getElementById('logo-clear-btn');
  const logoBtnText = document.getElementById('logo-btn-text');
  const logoStatus = document.getElementById('logo-status');
  const colorHexInput = document.getElementById('color-hex');
  const colorPreviewBtn = document.getElementById('color-preview-btn');
  const colorPanelToggle = document.getElementById('color-panel-toggle');
  const colorSlidersPanel = document.getElementById('color-sliders-panel');
  const hueSlider = document.getElementById('hue-slider');
  const brightSlider = document.getElementById('brightness-slider');
  const form = document.getElementById('create-form');
  const submitBtn = document.getElementById('create-submit');

  duenoInput.addEventListener('input', () => {
    state.dueno_nombre = duenoInput.value;
    updateCounter(duenoInput, duenoCounter, 30);
  });

  bizInput.addEventListener('input', () => {
    state.nombre_negocio = bizInput.value;
    updateCounter(bizInput, bizCounter, 40);
    updateLivePreview();
  });

  logoInput.addEventListener('change', async () => {
    const file = logoInput.files && logoInput.files[0];
    if (!file) return;
    logoStatus.textContent = 'Optimizando logo...';
    showError('');
    try {
      const res = await compressLogoFile(file);
      state.logo_data = res.dataUrl;
      const kb = (res.bytes / 1024).toFixed(1);
      logoBtnText.textContent = 'Cambiar logo';
      logoClearBtn.classList.remove('hidden');
      logoStatus.textContent = `Logo listo (${kb} KB · ${res.width}×${res.height}px).`;
      updateLivePreview();
    } catch (err) {
      logoInput.value = '';
      state.logo_data = '';
      logoStatus.textContent = err?.message || 'No pudimos procesar el logo.';
      updateLivePreview();
    }
  });

  logoClearBtn.addEventListener('click', () => {
    logoInput.value = '';
    state.logo_data = '';
    logoBtnText.textContent = 'Subir logo (se comprime solo)';
    logoClearBtn.classList.add('hidden');
    logoStatus.textContent = 'Si no subes logo, la plaquita mostrará tus iniciales automáticamente.';
    updateLivePreview();
  });

  const toggleColorPanel = () => {
    const isHidden = colorSlidersPanel.classList.toggle('hidden');
    const expanded = String(!isHidden);
    colorPreviewBtn.setAttribute('aria-expanded', expanded);
    colorPanelToggle.setAttribute('aria-expanded', expanded);
    colorPanelToggle.textContent = isHidden ? 'Ajustar' : 'Listo';
  };

  colorPreviewBtn.addEventListener('click', toggleColorPanel);
  colorPanelToggle.addEventListener('click', toggleColorPanel);

  hueSlider.addEventListener('input', () => {
    state.colorHsl.h = Number(hueSlider.value);
    if (state.colorHsl.s < 25) state.colorHsl.s = 72;
    if (state.colorHsl.l > 94 || state.colorHsl.l < 12) {
      state.colorHsl.l = 56;
      brightSlider.value = '56';
    }
    const hex = hslToHex(state.colorHsl.h, state.colorHsl.s, state.colorHsl.l);
    state.color_hex = hex;
    colorHexInput.value = hex;
    updateBrightnessTrack();
    updateLivePreview();
  });

  brightSlider.addEventListener('input', () => {
    state.colorHsl.l = Number(brightSlider.value);
    const hex = hslToHex(state.colorHsl.h, state.colorHsl.s, state.colorHsl.l);
    state.color_hex = hex;
    colorHexInput.value = hex;
    updateLivePreview();
  });

  colorHexInput.addEventListener('input', () => {
    let val = colorHexInput.value.trim().toUpperCase();
    if (val && !val.startsWith('#')) {
      val = `#${val}`;
    }
    if (isValidHex(val)) {
      syncColorControlsFromHex(val, { updateHexInput: false });
      updateLivePreview();
    }
  });

  colorHexInput.addEventListener('blur', () => {
    syncColorControlsFromHex(colorHexInput.value);
    updateLivePreview();
  });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    showError('');

    const dueno = duenoInput.value.trim();
    const negocio = bizInput.value.trim();
    if (!dueno) {
      showError('Por favor escribe tu nombre.');
      duenoInput.focus();
      return;
    }
    if (!negocio) {
      showError('Por favor escribe el nombre de tu emprendimiento.');
      bizInput.focus();
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Creando tu buzón...';

    try {
      const response = await fetch('/api/boards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dueno_nombre: dueno,
          nombre_negocio: negocio,
          logo_data: state.logo_data,
          logo_forma: state.logo_forma,
          color_hex: normalizeHex(state.color_hex),
          buzon_id: state.buzon_id,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        showError(data.error || 'No pudimos crear tu buzón. Intenta nuevamente.');
        return;
      }
      showDeliveryView(data);
    } catch {
      showError('Sin conexión. Revisa tu internet e intenta nuevamente.');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Crea mi buzón';
    }
  });

  // Botones de pantalla de entrega
  document.getElementById('copy-public-btn').addEventListener('click', async () => {
    if (!state.created) return;
    const ok = await copyToClipboard(state.created.publicUrl);
    showToast(ok ? '¡Copiado!' : 'Copia el enlace manualmente');
  });

  document.getElementById('share-public-btn').addEventListener('click', async () => {
    if (!state.created) return;
    await shareWhatsAppOrNative({
      title: `Buzón de ${state.created.board.nombre_negocio}`,
      text: SHARE_CAPTION,
      url: state.created.publicUrl,
    });
  });

  document.getElementById('copy-story-caption-btn').addEventListener('click', async () => {
    if (!state.created) return;
    const caption = `${SHARE_CAPTION}\n${state.created.publicUrl}`;
    const ok = await copyToClipboard(caption);
    showToast(ok ? '¡Texto para Historia copiado!' : 'Copia el texto manualmente');
  });

  document.getElementById('copy-private-btn').addEventListener('click', async () => {
    if (!state.created) return;
    const ok = await copyToClipboard(state.created.privateUrl);
    showToast(ok ? '¡Link privado copiado!' : 'Copia el enlace manualmente');
  });

  document.getElementById('create-another-btn').addEventListener('click', () => {
    document.getElementById('delivery-view').classList.add('hidden');
    document.getElementById('create-view').classList.remove('hidden');
    form.reset();
    state.dueno_nombre = '';
    state.nombre_negocio = '';
    state.logo_data = '';
    state.logo_forma = 'circulo';
    state.color_hex = '#FFFFFF';
    state.colorHsl = { h: 200, s: 72, l: 100 };
    state.buzon_id = DEFAULT_BUZON_ID;
    logoBtnText.textContent = 'Subir logo (se comprime solo)';
    logoClearBtn.classList.add('hidden');
    logoStatus.textContent = 'Si no subes logo, la plaquita mostrará tus iniciales automáticamente.';
    syncColorControlsFromHex('#FFFFFF');
    updateCounter(duenoInput, duenoCounter, 30);
    updateCounter(bizInput, bizCounter, 40);
    renderShapes();
    renderMailboxes();
    renderSavedBoards();
    updateLivePreview();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

function init() {
  renderSavedBoards();
  renderShapes();
  renderSwatches();
  renderMailboxes();
  syncColorControlsFromHex(state.color_hex);
  updateLivePreview();
  bindEvents();
}

init();
