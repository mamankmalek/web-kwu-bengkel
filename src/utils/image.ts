export const MAX_RAW_IMAGE_BYTES = 25 * 1024 * 1024;
export const TARGET_DATA_URL_LENGTH = 1_400_000;
export const HARD_MAX_DATA_URL_LENGTH = 4_500_000;

const SUPPORTED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/avif',
]);

const SUPPORTED_IMAGE_EXT_RE = /\.(?:jpe?g|png|webp|heic|heif|avif)$/i;

export function isSupportedImageFile(
  file: Pick<File, 'type' | 'name' | 'size'> | null | undefined
): boolean {
  if (!file || !file.size) return false;
  const mime = String(file.type || '').trim().toLowerCase();
  if (mime) {
    return SUPPORTED_IMAGE_MIME_TYPES.has(mime) || mime.startsWith('image/');
  }
  return SUPPORTED_IMAGE_EXT_RE.test(String(file.name || '').trim());
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxDimension = 1600
): { width: number; height: number } {
  const safeMax = Math.max(64, Math.round(maxDimension));
  const scale = Math.min(1, safeMax / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function compressImage(
  source: CanvasImageSource,
  width: number,
  height: number
): string {
  if (!width || !height) throw new Error('Foto belum siap.');
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Kanvas gambar tidak tersedia.');

  const dimensionSteps = [1600, 1280, 960, 720];
  const qualitySteps = [0.82, 0.7, 0.56, 0.42];

  let smallestData = '';

  for (const maxDim of dimensionSteps) {
    const target = computeScaledDimensions(width, height, maxDim);
    canvas.width = target.width;
    canvas.height = target.height;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);

    for (const quality of qualitySteps) {
      const data = canvas.toDataURL('image/jpeg', quality);
      if (!smallestData || data.length < smallestData.length) {
        smallestData = data;
      }
      if (data.length <= TARGET_DATA_URL_LENGTH) {
        return data;
      }
    }
  }

  if (smallestData && smallestData.length <= HARD_MAX_DATA_URL_LENGTH) {
    return smallestData;
  }

  throw new Error('Foto terlalu besar untuk diunggah. Coba ambil ulang lewat Kamera.');
}

async function loadImageElement(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  if (typeof image.decode === 'function') {
    await image.decode();
    return image;
  }
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('Foto tidak dapat dibaca.'));
  });
  return image;
}

export async function readEvidenceFile(file: File | undefined | null): Promise<string> {
  if (!isSupportedImageFile(file) || !file) {
    throw new Error('Pilih berkas foto (JPG, PNG, WebP, atau foto kamera).');
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('Ukuran foto terlalu besar (maksimal 25 MB).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    try {
      const image = await loadImageElement(objectUrl);
      return compressImage(
        image,
        image.naturalWidth || image.width,
        image.naturalHeight || image.height
      );
    } catch {
      if (typeof createImageBitmap === 'function') {
        const bitmap = await createImageBitmap(file);
        try {
          return compressImage(bitmap, bitmap.width, bitmap.height);
        } finally {
          bitmap.close?.();
        }
      }
      throw new Error(
        'Format foto belum didukung browser. Coba screenshot atau ambil ulang lewat Kamera.'
      );
    }
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function readProofFile(file: File): Promise<string> {
  return readEvidenceFile(file);
}

export async function createWatermarkedAttendanceImage(params: {
  source: string;
  groupLabel: string;
  staff: string;
  capturedAt: string;
  latitude: number;
  longitude: number;
  accuracy: number;
}): Promise<string> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Foto tidak dapat dibuka.'));
    img.src = params.source;
  });

  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  canvas.width = Math.max(640, Math.round(img.width * scale));
  const photoHeight = Math.round((img.height * canvas.width) / img.width);
  const font = Math.max(18, Math.round(canvas.width / 36));
  const lineHeight = Math.round(font * 1.5);
  const footer = lineHeight * 5;
  canvas.height = photoHeight + footer;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Kanvas watermark tidak tersedia.');

  ctx.drawImage(img, 0, 0, canvas.width, photoHeight);
  ctx.fillStyle = '#102b46';
  ctx.fillRect(0, photoHeight, canvas.width, footer);
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${font}px sans-serif`;

  const lines = [
    `LBMM • ${params.groupLabel} • ${params.staff}`,
    `${new Date(params.capturedAt).toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour12: false,
    })} WIB`,
    `GPS: ${params.latitude.toFixed(6)}, ${params.longitude.toFixed(6)}`,
    `Akurasi ±${Math.round(params.accuracy)} m`,
  ];

  lines.forEach((line, i) =>
    ctx.fillText(line, font, photoHeight + lineHeight * (i + 1), canvas.width - font * 2)
  );

  return compressImage(canvas, canvas.width, canvas.height);
}
