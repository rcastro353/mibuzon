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
