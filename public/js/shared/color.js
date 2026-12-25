const CREAM_BASE = { r: 250, g: 248, b: 245 }; // #FAF8F5
const HEX_RE = /^#?([0-9a-f]{6})$/i;
const DARK_NEUTRAL = '#2F2A26';
const LIGHT_TEXT = '#FFFFFF';

export function normalizeHex(input, fallback = '#FFFFFF') {
  const m = HEX_RE.exec(String(input ?? '').trim());
  if (!m) return fallback;
  return `#${m[1].toUpperCase()}`;
}

export function isValidHex(input) {
  return /^#[0-9a-f]{6}$/i.test(String(input ?? '').trim());
}

export function hexToRgb(hex) {
  const norm = normalizeHex(hex);
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
  };
}

export function rgbToHex({ r, g, b }) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()
  );
}

export function hexToHsl(hex) {
  const { r: r255, g: g255, b: b255 } = hexToRgb(hex);
  const r = r255 / 255;
  const g = g255 / 255;
  const b = b255 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;
  if (delta !== 0) {
    s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    switch (max) {
      case r:
        h = (g - b) / delta + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / delta + 2;
        break;
      default:
        h = (r - g) / delta + 4;
        break;
    }
    h /= 6;
  }

  return {
    h: Math.round(h * 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

export function hslToHex(h, s, l) {
  const hn = (((Number(h) || 0) % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(100, Number(s) || 0)) / 100;
  const ln = Math.max(0, Math.min(100, Number(l) || 0)) / 100;

  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hn < 60) {
    r1 = c;
    g1 = x;
  } else if (hn < 120) {
    r1 = x;
    g1 = c;
  } else if (hn < 180) {
    g1 = c;
    b1 = x;
  } else if (hn < 240) {
    g1 = x;
    b1 = c;
  } else if (hn < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return rgbToHex({
    r: (r1 + m) * 255,
    g: (g1 + m) * 255,
    b: (b1 + m) * 255,
  });
}

/**
 * Interpolación RGB pura (sin depender de color-mix()):
 * ~18% color de marca + ~82% crema cálido (#FAF8F5).
 */
export function computePastelBackground(brandHex, ratio = 0.18) {
  const brand = hexToRgb(brandHex);
  const keep = 1 - ratio;
  return rgbToHex({
    r: brand.r * ratio + CREAM_BASE.r * keep,
    g: brand.g * ratio + CREAM_BASE.g * keep,
    b: brand.b * ratio + CREAM_BASE.b * keep,
  });
}

function srgbToLinear(channel) {
  const s = channel / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/**
 * Luminancia relativa WCAG (0 = negro, 1 = blanco).
 */
export function getRelativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

/**
 * Calcula la paleta derivada con contraste automático.
 * Si el color es blanco o muy claro, los acentos/botones/bordes cambian a #2F2A26
 * y se marca isLightBrand = true para reforzar la drop-shadow del buzón.
 */
export function computeBrandTheme(inputHex) {
  const hex = normalizeHex(inputHex, '#FFFFFF');
  const luminance = getRelativeLuminance(hex);
  const isLightBrand = luminance > 0.72;
  const accent = isLightBrand ? DARK_NEUTRAL : hex;
  const accentLum = getRelativeLuminance(accent);
  const accentText = accentLum > 0.45 ? DARK_NEUTRAL : LIGHT_TEXT;
  const pastel = computePastelBackground(hex, 0.18);

  return {
    brandHex: hex,
    pastel,
    accent,
    accentText,
    luminance,
    isLightBrand,
  };
}

export function applyBrandThemeToDocument(hex) {
  const theme = computeBrandTheme(hex);
  const root = document.documentElement;
  root.style.setProperty('--brand-pastel', theme.pastel);
  root.style.setProperty('--brand-accent', theme.accent);
  root.style.setProperty('--brand-accent-text', theme.accentText);
  return theme;
}
