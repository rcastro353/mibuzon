import {
  getInitials,
  getMailboxConfig,
  LOGO_SHAPES,
  MAILBOXES,
  SUGGESTED_COLORS,
} from './shared/config.js';
import { applyBrandThemeToDocument, isValidHex, normalizeHex } from './shared/color.js';
import {
  buildWhatsAppUrl,
  clearNode,
  copyToClipboard,
  el,
  mountTurnstile,
  setText,
  shareWhatsAppOrNative,
  showToast,
} from './shared/dom.js';
import { compressLogoFile } from './shared/image.js';

const state = {
  dueno_nombre: '',
  nombre_negocio: '',
  logo_data: '',
  logo_forma: 'circulo',
  color_hex: '#FFFFFF',
  buzon_id: 1,
  turnstileSiteKey: '',
  devTurnstileBypass: false,
  turnstileHandle: null,
  created: null,
};

function updateLivePreview() {
  const theme = applyBrandThemeToDocument(state.color_hex);
  const stage = document.getElementById('preview-stage');
  stage.classList.toggle('is-light-brand', theme.isLightBrand);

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

  // Marcar swatch activo si coincide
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
        state.color_hex = item.hex;
        document.getElementById('color-picker').value = item.hex;
        document.getElementById('color-hex').value = item.hex;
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

function showDeliveryView(result) {
  state.created = result;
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
  const colorPicker = document.getElementById('color-picker');
  const colorHexInput = document.getElementById('color-hex');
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

  colorPicker.addEventListener('input', () => {
    const hex = normalizeHex(colorPicker.value);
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
      state.color_hex = val;
      colorPicker.value = val;
      updateLivePreview();
    }
  });

  colorHexInput.addEventListener('blur', () => {
    const norm = normalizeHex(colorHexInput.value, state.color_hex);
    state.color_hex = norm;
    colorHexInput.value = norm;
    colorPicker.value = norm;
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

    const token = state.turnstileHandle ? state.turnstileHandle.getToken() : '';
    if (state.turnstileSiteKey && !token) {
      showError('Completa la verificación de seguridad antes de crear tu buzón.');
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
          turnstile_token: token,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        showError(data.error || 'No pudimos crear tu buzón. Intenta nuevamente.');
        if (state.turnstileHandle) state.turnstileHandle.reset();
        return;
      }
      showDeliveryView(data);
    } catch {
      showError('Sin conexión. Revisa tu internet e intenta nuevamente.');
      if (state.turnstileHandle) state.turnstileHandle.reset();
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
    const caption = `Déjame una carta con tu nombre en el buzón de fin de año de ${state.created.board.nombre_negocio} ✉️ Las abro el 31 de diciembre:`;
    await shareWhatsAppOrNative({
      title: `Buzón de ${state.created.board.nombre_negocio}`,
      text: caption,
      url: state.created.publicUrl,
    });
  });

  document.getElementById('copy-story-caption-btn').addEventListener('click', async () => {
    if (!state.created) return;
    const caption = `Déjame una carta de fin de año en mi buzón ✉️ Las abro el 31 de diciembre:\n${state.created.publicUrl}`;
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
    state.buzon_id = 1;
    logoBtnText.textContent = 'Subir logo (se comprime solo)';
    logoClearBtn.classList.add('hidden');
    logoStatus.textContent = 'Si no subes logo, la plaquita mostrará tus iniciales automáticamente.';
    document.getElementById('color-picker').value = '#FFFFFF';
    document.getElementById('color-hex').value = '#FFFFFF';
    updateCounter(duenoInput, duenoCounter, 30);
    updateCounter(bizInput, bizCounter, 40);
    renderShapes();
    renderMailboxes();
    updateLivePreview();
    if (state.turnstileHandle) state.turnstileHandle.reset();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

async function init() {
  renderShapes();
  renderSwatches();
  renderMailboxes();
  updateLivePreview();
  bindEvents();

  try {
    const res = await fetch('/api/config', { cache: 'no-store' });
    if (res.ok) {
      const cfg = await res.json();
      state.turnstileSiteKey = cfg.turnstileSiteKey || '';
      state.devTurnstileBypass = Boolean(cfg.devTurnstileBypass);
      if (state.turnstileSiteKey) {
        state.turnstileHandle = await mountTurnstile(
          document.getElementById('create-turnstile'),
          state.turnstileSiteKey
        );
      }
    }
  } catch {
    // Continuar; si falla el backend el usuario verá aviso al enviar
  }
}

init();
