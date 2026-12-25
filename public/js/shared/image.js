const START_MAX_DIMENSION = 256;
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

function loadImageFromSrc(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image_load_failed'));
    img.src = src;
  });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('filereader_failed'));
    reader.readAsDataURL(file);
  });
}

/**
 * Decodificador resiliente de 3 niveles para WebViews de Android/iOS/Instagram/WhatsApp:
 * 1) createImageBitmap(file) — sin URL blob:, respeta orientación EXIF
 * 2) FileReader.readAsDataURL(file) -> Image
 * 3) URL.createObjectURL(file) -> Image
 */
async function loadDrawableImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // noop
          }
        },
      };
    } catch {
      // Continuar con fallback FileReader
    }
  }

  try {
    const dataUrl = await readFileAsDataUrl(file);
    if (dataUrl) {
      const img = await loadImageFromSrc(dataUrl);
      return {
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => {},
      };
    }
  } catch {
    // Continuar con fallback ObjectURL
  }

  let objectUrl = '';
  try {
    objectUrl = URL.createObjectURL(file);
    const img = await loadImageFromSrc(objectUrl);
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {
          // noop
        }
      },
    };
  } catch {
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // noop
      }
    }
    throw new Error('No pudimos leer esta imagen. Prueba con una foto o captura diferente.');
  }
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
 * Redimensiona y comprime cualquier logo (PNG sin fondo, JPG con fondo blanco, WebP, captura)
 * en el navegador a WebP (<= 256x256, objetivo < 25 KB, tope 40 KB).
 * - WebP conserva transparencia de logos PNG sin fondo.
 * - Si cae a JPEG, pinta fondo #FFFFFF para que logos transparentes nunca se vean negros.
 */
export async function compressLogoFile(file) {
  if (!file) throw new Error('Archivo inválido.');

  const drawable = await loadDrawableImage(file);
  try {
    const srcW = drawable.width;
    const srcH = drawable.height;
    if (!srcW || !srcH) {
      throw new Error('La imagen no tiene dimensiones válidas.');
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Tu navegador no permite optimizar la imagen.');
    }

    const maxDims = [START_MAX_DIMENSION, 192, 144, 112];
    const qualities = [0.85, 0.72, 0.58, 0.45, 0.34];
    const formats = ['image/webp', 'image/jpeg'];
    let best = null;

    for (const maxDim of maxDims) {
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
      const width = Math.max(1, Math.round(srcW * scale));
      const height = Math.max(1, Math.round(srcH * scale));
      canvas.width = width;
      canvas.height = height;

      for (const mime of formats) {
        if (mime === 'image/jpeg') {
          // Fondo blanco sólido para no volver negro un PNG sin fondo al caer a JPEG
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
        } else {
          ctx.clearRect(0, 0, width, height);
        }
        ctx.drawImage(drawable.source, 0, 0, width, height);

        for (const q of qualities) {
          const dataUrl = encodeCanvas(canvas, mime, q);
          if (!dataUrl) break;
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
    }

    if (!best || best.bytes > MAX_BYTES) {
      throw new Error(
        'El logo es demasiado pesado incluso tras comprimirlo (máx. 40 KB). Prueba con una versión más simple.'
      );
    }
    return best;
  } finally {
    drawable.cleanup();
  }
}
