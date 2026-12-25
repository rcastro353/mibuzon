const MAX_DIMENSION = 256;
const TARGET_BYTES = 25 * 1024;
const MAX_BYTES = 40 * 1024;

function dataUrlByteSize(dataUrl) {
  const comma = dataUrl.indexOf(',');
  if (comma === -1) return Infinity;
  const b64 = dataUrl.slice(comma + 1);
  let padding = 0;
  if (b64.endsWith('==')) padding = 2;
  else if (b64.endsWith('=')) padding = 1;
  return Math.floor((b64.length * 3) / 4) - padding;
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('No pudimos leer esta imagen. Prueba con un PNG o JPG diferente.'));
    };
    img.src = objectUrl;
  });
}

function encodeCanvas(canvas, mime, quality) {
  try {
    const url = canvas.toDataURL(mime, quality);
    if (!url.startsWith(`data:${mime};base64,`)) return null;
    return url;
  } catch {
    return null;
  }
}

/**
 * Redimensiona y comprime un logo en el navegador a WebP (<= 256x256, objetivo < 25 KB, tope 40 KB).
 * Incluye fallback a JPEG si el WebView no soporta canvas.toDataURL('image/webp').
 */
export async function compressLogoFile(file) {
  if (!file) throw new Error('Archivo inválido.');
  if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type || '')) {
    throw new Error('Por favor selecciona una imagen PNG, JPG o WebP.');
  }

  const img = await loadImageFromFile(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    throw new Error('La imagen no tiene dimensiones válidas.');
  }

  let scale = Math.min(1, MAX_DIMENSION / Math.max(srcW, srcH));
  let width = Math.max(1, Math.round(srcW * scale));
  let height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Tu navegador no permite optimizar la imagen.');
  }

  const qualities = [0.85, 0.72, 0.6, 0.48, 0.36];
  const formats = ['image/webp', 'image/jpeg'];
  let best = null;

  for (let pass = 0; pass < 2; pass++) {
    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const mime of formats) {
      for (const q of qualities) {
        const dataUrl = encodeCanvas(canvas, mime, q);
        if (!dataUrl) break; // Formato no soportado en este navegador
        const bytes = dataUrlByteSize(dataUrl);
        if (!best || bytes < best.bytes) {
          best = { dataUrl, bytes, mime, width, height };
        }
        if (bytes <= TARGET_BYTES) {
          return { dataUrl, bytes, mime, width, height };
        }
      }
      if (best && best.bytes <= MAX_BYTES) {
        return best;
      }
    }

    // Segundo intento ligeramente más pequeño si quedó muy pesada
    width = Math.max(64, Math.round(width * 0.78));
    height = Math.max(64, Math.round(height * 0.78));
  }

  if (!best || best.bytes > MAX_BYTES) {
    throw new Error(
      'El logo es demasiado pesado incluso tras comprimirlo (máx. 40 KB). Prueba con una versión más simple.'
    );
  }
  return best;
}
