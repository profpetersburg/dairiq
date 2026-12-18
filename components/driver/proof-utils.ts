/** Matches the `delivery-proof` storage bucket: 15 MB, images and PDF only. */
export const MAX_PROOF_BYTES = 15 * 1024 * 1024;
export const SLIP_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,application/pdf';
const SLIP_TYPES = SLIP_ACCEPT.split(',');

export function isAllowedSlipType(file: File): boolean {
  return SLIP_TYPES.includes(file.type);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Shrinks a camera photo before upload so it sends quickly on a weak connection.
 * Returns the original file whenever it cannot safely do better (HEIC cannot be
 * decoded in most browsers, non-images, decode failures, or no size saving).
 */
export async function compressImage(file: File, maxEdge = 1600, quality = 0.82): Promise<File> {
  if (!file.type.startsWith('image/') || /hei[cf]/.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close?.();
      return file;
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'photo'}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
  } catch {
    return file;
  }
}

/**
 * Turns a thrown value into text that is safe to show a driver.
 * Supabase RPC errors are plain objects (not `Error`), so their message was
 * previously lost. Only deliberate validation errors (SQLSTATE 22023) are shown.
 */
export function userFacingError(error: unknown, fallback: string): string {
  if (error && typeof error === 'object') {
    const { message, code } = error as { message?: unknown; code?: unknown };
    if (code === '22023' && typeof message === 'string' && message) return message;
  }
  return fallback;
}

export type ProofType = 'RECIPIENT_NAME'|'SIGNATURE'|'PHOTO'|'OTP'|'GATE_NOTE';
export type Form = {
  type: ProofType;
  name: string;
  relationship: string;
  phone: string;
  notes: string;
  photo: File | null;
  sigMode: 'pad' | 'slip';
  sigPad: File | null;
  slip: File | null;
};
export type Field = 'name' | 'photo' | 'signature' | 'note' | 'phone';

export const EMPTY: Form = {
  type: 'RECIPIENT_NAME', name: '', relationship: '', phone: '', notes: '',
  photo: null, sigMode: 'pad', sigPad: null, slip: null,
};

/** Mirrors the rules in `submit_delivery_proof`, plus a few that save the driver a failed upload. */
export function validateProof(form: Form): Partial<Record<Field, string>> {
  const errors: Partial<Record<Field, string>> = {};
  const needsName = form.type === 'RECIPIENT_NAME' || form.type === 'OTP';
  if (needsName && !form.name.trim()) errors.name = 'err.name';
  if (form.type === 'PHOTO') {
    if (!form.photo) errors.photo = 'err.photo';
    else if (!form.photo.type.startsWith('image/')) errors.photo = 'err.type';
  }
  if (form.type === 'SIGNATURE') {
    const file = form.sigMode === 'pad' ? form.sigPad : form.slip;
    if (!file) errors.signature = 'err.signature';
    else if (form.sigMode === 'slip' && !isAllowedSlipType(file)) errors.signature = 'err.type';
    else if (form.sigMode === 'slip' && file.size > MAX_PROOF_BYTES) errors.signature = 'err.size';
  }
  if (form.type === 'GATE_NOTE' && !form.notes.trim()) errors.note = 'err.note';
  const digits = form.phone.replace(/\D/g, '');
  if (form.phone.trim() && (digits.length < 9 || digits.length > 15)) errors.phone = 'err.phone';
  return errors;
}

