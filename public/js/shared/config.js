export const MAX_BUZON_ID = 12;
export const MAX_CARTA_ID = 10;

// Orden de visualización: primero los 6 buzones personalizados (7..12), luego los 6 originales (1..6).
// Los IDs se mantienen intactos para no afectar buzones ya guardados en D1 ni las imágenes OG.
export const MAILBOXES = [
  { id: 7, label: 'Rojo navideño', src: '/assets/buzones/buzon-7.webp', plaqueTop: '75.9%' },
  { id: 8, label: 'Madera navideña', src: '/assets/buzones/buzon-8.webp', plaqueTop: '75.3%' },
  { id: 9, label: 'Rosa pajarito', src: '/assets/buzones/buzon-9.webp', plaqueTop: '83.4%' },
  { id: 10, label: 'Celeste pastel', src: '/assets/buzones/buzon-10.webp', plaqueTop: '76.4%' },
  { id: 11, label: 'Negro elegante', src: '/assets/buzones/buzon-11.webp', plaqueTop: '76.1%' },
  { id: 12, label: 'Rosa lazos', src: '/assets/buzones/buzon-12.webp', plaqueTop: '75.7%' },
  { id: 1, label: 'Rojo postal', src: '/assets/buzones/buzon-1.webp', plaqueTop: '68%' },
  { id: 2, label: 'Verde pino', src: '/assets/buzones/buzon-2.webp', plaqueTop: '68%' },
  { id: 3, label: 'Azul noche', src: '/assets/buzones/buzon-3.webp', plaqueTop: '68%' },
  { id: 4, label: 'Crema artesanal', src: '/assets/buzones/buzon-4.webp', plaqueTop: '68%' },
  { id: 5, label: 'Terracota', src: '/assets/buzones/buzon-5.webp', plaqueTop: '68%' },
  { id: 6, label: 'Carbón dorado', src: '/assets/buzones/buzon-6.webp', plaqueTop: '68%' },
];

export const LETTER_STYLES = [
  { id: 1, label: 'Crema', tag: 'Carta de fin de año', isImage: false, isDark: false },
  { id: 2, label: 'Postal aérea', tag: 'Vía aérea · 2026', isImage: false, isDark: false },
  { id: 3, label: 'Kraft', tag: 'Nota artesanal', isImage: false, isDark: false },
  { id: 4, label: 'Noche dorada', tag: 'Noche vieja · 2026', isImage: false, isDark: true },
  { id: 5, label: 'Pastel', tag: 'Un mensaje bonito', isImage: false, isDark: false },
  { id: 6, label: 'Cuaderno', tag: 'Apunte de cierre', isImage: false, isDark: false },
  {
    id: 7,
    label: 'Fuegos',
    tag: 'Feliz 2027',
    isImage: true,
    image: '/assets/cartas/carta-7.webp',
    thumb: '/assets/cartas/thumb-carta-7.webp',
    isDark: true,
  },
  {
    id: 8,
    label: 'Nubes',
    tag: 'Con mucho cariño',
    isImage: true,
    image: '/assets/cartas/carta-8.webp',
    thumb: '/assets/cartas/thumb-carta-8.webp',
    isDark: false,
  },
  {
    id: 9,
    label: 'Corona',
    tag: 'Carta de fin de año',
    isImage: true,
    image: '/assets/cartas/carta-9.webp',
    thumb: '/assets/cartas/thumb-carta-9.webp',
    isDark: false,
  },
  {
    id: 10,
    label: 'Lazos',
    tag: 'Un mensaje bonito',
    isImage: true,
    image: '/assets/cartas/carta-10.webp',
    thumb: '/assets/cartas/thumb-carta-10.webp',
    isDark: false,
  },
];

export const SUGGESTED_COLORS = [
  { hex: '#F9C6D0', label: 'Rosadito pastel' },
  { hex: '#B8E0F6', label: 'Celestito pastel' },
  { hex: '#E11D74', label: 'Rosado fucsia' },
  { hex: '#14B8A6', label: 'Turquesa' },
  { hex: '#1F1F1F', label: 'Negro' },
  { hex: '#00A86B', label: 'Verde jade' },
  { hex: '#7C3AED', label: 'Morado' },
];

export const LOGO_SHAPES = [
  { id: 'cuadro', label: 'Cuadrito' },
  { id: 'circulo', label: 'Circulito' },
  { id: 'rectangulo', label: 'Rectangulito' },
];

export function getMailboxConfig(id) {
  const safe = Math.min(MAX_BUZON_ID, Math.max(1, Number(id) || 1));
  return MAILBOXES.find((m) => m.id === safe) || MAILBOXES[0];
}

export function getMailboxSrc(id) {
  return getMailboxConfig(id).src;
}

export function getLetterStyle(id) {
  const safe = Math.min(MAX_CARTA_ID, Math.max(1, Number(id) || 1));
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
