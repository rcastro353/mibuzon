/**
 * Fuente única de verdad para los límites del catálogo y capacidad de buzón en el backend.
 * Al agregar nuevos buzones o cartas en public/assets/, actualiza MAX_BUZON_ID / MAX_CARTA_ID.
 */
export const MAX_BUZON_ID = 12;
export const MAX_CARTA_ID = 10;

// Capacidad por buzón: se muestra "Buzón lleno" desde 27, y el tope estricto es 30
// para que envíos simultáneos en vuelo no fallen.
export const BOARD_FULL_DISPLAY_LIMIT = 27;
export const BOARD_HARD_MAX_MESSAGES = 30;
