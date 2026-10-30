import { supabase } from '@/lib/supabase';

export const PRODUCT_IMAGE_BUCKET = 'marketplace-products';
export const PRODUCT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const PRODUCT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Longest edge kept when a photo is re-encoded, and the size we aim to stay under. */
const MAX_EDGE = 1600;
const TARGET_BYTES = 4_500_000;
const OUTPUT_TYPE = 'image/jpeg';

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), OUTPUT_TYPE, quality));
}

function jpegName(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').trim() || 'product-photo';
  return `${base}.jpg`;
}

/**
 * Photos taken on a phone are routinely 4-8 MB and wider than the bucket accepts,
 * so shrink and re-encode them in the browser. Anything already small enough, and
 * any format the browser cannot decode, is returned untouched and reported by the
 * caller's own type and size checks.
 */
export async function prepareProductImage(file: File): Promise<File> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }

  const longestEdge = Math.max(bitmap.width, bitmap.height);
  if (file.size <= TARGET_BYTES && longestEdge <= MAX_EDGE) {
    bitmap.close();
    return file;
  }

  const scale = Math.min(1, MAX_EDGE / longestEdge);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));

  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    return file;
  }

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  let quality = 0.85;
  let blob = await canvasToBlob(canvas, quality);
  while (blob && blob.size > TARGET_BYTES && quality > 0.45) {
    quality -= 0.15;
    blob = await canvasToBlob(canvas, quality);
  }

  if (!blob) return file;
  return new File([blob], jpegName(file.name), { type: OUTPUT_TYPE });
}

/**
 * Uploads a product image for a supplier and returns the stored path, or the
 * reason it could not be stored so the caller can say something specific.
 */
export async function uploadProductImage(
  supplierId: string,
  file: File
): Promise<{ path: string } | { error: 'unsupported' | 'too-large' | 'failed' }> {
  const prepared = await prepareProductImage(file);
  const type = (prepared.type || '').toLowerCase();

  if (!PRODUCT_IMAGE_TYPES.includes(type)) return { error: 'unsupported' };
  if (prepared.size > PRODUCT_IMAGE_MAX_BYTES) return { error: 'too-large' };

  const extension = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${supplierId}/${crypto.randomUUID()}.${extension}`;

  const { error } = await supabase.storage
    .from(PRODUCT_IMAGE_BUCKET)
    .upload(path, prepared, { upsert: false, contentType: type });

  if (error) return { error: 'failed' };
  return { path };
}
