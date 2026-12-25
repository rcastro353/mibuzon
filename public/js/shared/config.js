export const MAILBOXES = [
  { id: 1, label: 'Rojo postal', src: '/assets/buzones/buzon-1.webp' },
  { id: 2, label: 'Verde pino', src: '/assets/buzones/buzon-2.webp' },
  { id: 3, label: 'Azul noche', src: '/assets/buzones/buzon-3.webp' },
  { id: 4, label: 'Crema artesanal', src: '/assets/buzones/buzon-4.webp' },
  { id: 5, label: 'Terracota', src: '/assets/buzones/buzon-5.webp' },
  { id: 6, label: 'Carbón dorado', src: '/assets/buzones/buzon-6.webp' },
];

export const LETTER_STYLES = [
  { id: 1, label: 'Crema', tag: 'Carta de fin de año' },
  { id: 2, label: 'Postal aérea', tag: 'Vía aérea · 2026' },
  { id: 3, label: 'Kraft', tag: 'Nota artesanal' },
  { id: 4, label: 'Noche dorada', tag: 'Noche vieja · 2026' },
  { id: 5, label: 'Pastel', tag: 'Un mensaje bonito' },
  { id: 6, label: 'Cuaderno', tag: 'Apunte de cierre' },
];

export const SUGGESTED_COLORS = [
  { hex: '#FFFFFF', label: 'Blanco' },
  { hex: '#C84B31', label: 'Terracota' },
  { hex: '#2D6A4F', label: 'Verde pino' },
  { hex: '#1D3557', label: 'Azul marino' },
  { hex: '#7C3AED', label: 'Uva' },
  { hex: '#D97706', label: 'Ámbar' },
];

export const LOGO_SHAPES = [
  { id: 'cuadro', label: 'Cuadrito' },
  { id: 'circulo', label: 'Circulito' },
  { id: 'rectangulo', label: 'Rectangulito' },
];

export function getMailboxSrc(id) {
  const safe = Math.min(6, Math.max(1, Number(id) || 1));
  return `/assets/buzones/buzon-${safe}.webp`;
}

export function getLetterStyle(id) {
  const safe = Math.min(6, Math.max(1, Number(id) || 1));
  return LETTER_STYLES.find((l) => l.id === safe) || LETTER_STYLES[0];
}

export function getInitials(businessName) {
  const cleaned = String(businessName ?? '')
    .trim()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ');
  if (!cleaned) return 'MB';
  const words = cleaned.split(' ').filter(Boolean);
  if (words.length >= 2) {
    return `${Array.from(words[0])[0]}${Array.from(words[1])[0]}`.toUpperCase();
  }
  const chars = Array.from(words[0]);
  return chars.slice(0, 2).join('').toUpperCase();
}
