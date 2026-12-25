import { PROFANITY_WORDS, MALICIOUS_PHRASES } from './blocklist.js';

export const MODERATION_ERROR_MESSAGE =
  'Tu mensaje contiene palabras o enlaces no permitidos. Por favor edítalo para enviarlo.';

// Caracteres invisibles de ancho cero / controles bidireccionales / soft hyphens
const INVISIBLE_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\u00AD\uFEFF]/g;

// Mapeo básico de leetspeak a letras equivalentes
const LEET_MAP = {
  '4': 'a',
  '@': 'a',
  '3': 'e',
  '1': 'i',
  '!': 'i',
  '|': 'i',
  '0': 'o',
  '5': 's',
  '$': 's',
  '7': 't',
};

// Dominios y URLs no permitidos (anti-spam)
const URL_RE =
  /(?:https?:\/\/|www\.|wa\.me\/|t\.me\/|bit\.ly\/|tinyurl\.com\/|instagram\.com|facebook\.com|fb\.com|tiktok\.com|\b[a-z0-9-]{2,}\.(?:com|net|org|xyz|io|ni|info|biz|co|me|app|dev|pages\.dev|workers\.dev|shop|store|online|site|link)\b)/i;

// Correos electrónicos
const EMAIL_RE = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/i;

// Secuencias tipo teléfono: 8 o más dígitos con separadores opcionales
const PHONE_RE = /(?:\+?\d[\s.\-()]*){8,}/;

// Repetición excesiva de un mismo carácter (8+ veces)
const EXCESSIVE_REPEAT_RE = /(.)\1{7,}/u;

// Secuencia de 3+ letras sueltas separadas por espacios o signos (ej: "p.u.t.o", "p u t o", "m-i-e-r-d-a")
const SPACED_LETTERS_RE = /\b(?:[a-z][\s._\-*]+){2,}[a-z]\b/g;

function applyLeet(str) {
  let out = '';
  for (const ch of str) {
    out += LEET_MAP[ch] ?? ch;
  }
  return out;
}

function collapseRuns(str, maxRun) {
  if (maxRun === 1) {
    return str.replace(/([a-z])\1+/g, '$1');
  }
  return str.replace(/([a-z])\1{2,}/g, '$1$1');
}

function collapseSeparatedLetters(str) {
  return str.replace(SPACED_LETTERS_RE, (match) => match.replace(/[\s._\-*]+/g, ''));
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Precompilar regex con límites de palabra estrictos para evitar falsos positivos
const WORD_REGEXES = PROFANITY_WORDS.map((word) => ({
  single: new RegExp(`(?<![a-z0-9])${escapeRegex(collapseRuns(word, 1))}(?![a-z0-9])`),
  double: new RegExp(`(?<![a-z0-9])${escapeRegex(collapseRuns(word, 2))}(?![a-z0-9])`),
}));

const PHRASE_REGEXES = MALICIOUS_PHRASES.map((phrase) => {
  const norm = phrase.toLowerCase().replace(/\s+/g, ' ').trim();
  return new RegExp(`(?<![a-z0-9])${escapeRegex(norm)}(?![a-z0-9])`);
});

/**
 * Normaliza un texto para inspección de moderación.
 * Devuelve múltiples variantes para detectar leetspeak, letras repetidas y separación por signos.
 */
export function normalizeText(raw) {
  const cleaned = String(raw ?? '')
    .replace(INVISIBLE_RE, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const leet = applyLeet(cleaned);
  // Mantener espacios y separadores básicos para detectar URLs/palabras y luego también colapsar "p.u.t.o"
  const spacedNorm = leet.replace(/[^a-z0-9\s._\-*]/g, ' ').replace(/\s+/g, ' ').trim();
  const deseparated = collapseSeparatedLetters(spacedNorm)
    .replace(/[._\-*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const base = spacedNorm.replace(/[._\-*]+/g, ' ').replace(/\s+/g, ' ').trim();

  return {
    raw: cleaned,
    base,
    deseparated,
    collapsed1: collapseRuns(base, 1),
    collapsed2: collapseRuns(base, 2),
    deseparated1: collapseRuns(deseparated, 1),
    deseparated2: collapseRuns(deseparated, 2),
  };
}

function isEmojiOnlySpam(raw) {
  const stripped = String(raw ?? '').replace(INVISIBLE_RE, '').trim();
  if (!stripped) return true;
  // Si no contiene ninguna letra ni número y tiene 4 o más caracteres no-espacio, considerar spam de emojis
  const hasWordChar = /[\p{L}\p{N}]/u.test(stripped);
  if (hasWordChar) return false;
  const nonSpace = stripped.replace(/\s+/g, '');
  // Contar codepoints (emojis y símbolos)
  const symbols = Array.from(nonSpace);
  return symbols.length >= 1;
}

/**
 * Evalúa un texto ingresado por el usuario (mensaje, autor, dueno_nombre o nombre_negocio).
 * Retorna { ok: boolean, reason?: string }.
 */
export function checkTextModeration(text, { fieldName = 'mensaje', allowSymbolsOnly = false } = {}) {
  const raw = String(text ?? '').replace(INVISIBLE_RE, '').trim();
  if (!raw) {
    return { ok: false, reason: 'empty' };
  }

  if (fieldName === 'mensaje' && !allowSymbolsOnly && isEmojiOnlySpam(raw)) {
    return { ok: false, reason: 'emoji_only' };
  }

  // Revisión anti-spam (antes de transformar '@' y '.' con leetspeak)
  const rawNoAccents = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (EMAIL_RE.test(rawNoAccents)) {
    return { ok: false, reason: 'email' };
  }
  if (URL_RE.test(rawNoAccents)) {
    return { ok: false, reason: 'url' };
  }
  if (PHONE_RE.test(rawNoAccents)) {
    return { ok: false, reason: 'phone' };
  }
  if (EXCESSIVE_REPEAT_RE.test(rawNoAccents.toLowerCase())) {
    return { ok: false, reason: 'repeat' };
  }

  const norm = normalizeText(raw);
  const candidatesSingle = [norm.collapsed1, norm.deseparated1];
  const candidatesDouble = [norm.base, norm.deseparated, norm.collapsed2, norm.deseparated2];

  // Frases maliciosas
  for (const re of PHRASE_REGEXES) {
    if (candidatesDouble.some((c) => re.test(c))) {
      return { ok: false, reason: 'phrase' };
    }
  }

  // Palabras prohibidas con límites de palabra
  for (const { single, double } of WORD_REGEXES) {
    if (candidatesDouble.some((c) => double.test(c)) || candidatesSingle.some((c) => single.test(c))) {
      return { ok: false, reason: 'word' };
    }
  }

  return { ok: true };
}
