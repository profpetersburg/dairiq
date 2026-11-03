/**
 * Client-side PDF validation for insurance document uploads.
 *
 * Checks performed:
 * - Magic bytes (%PDF-) confirm the file is actually a PDF, not just a renamed file.
 * - Password protection / encryption (the /Encrypt entry in the trailer).
 * - Digital signature detection (/ByteRange or /SigFlags in the catalog).
 * - Page count (extracted from the PDF cross-reference or /Count entries).
 * - File size (checked by the caller, but a helper is provided).
 *
 * No external dependencies — raw byte parsing keeps the bundle small and
 * works in the browser without a full PDF rendering library.
 */

export type PdfValidationResult = {
  valid: boolean;
  pageCount: number;
  isEncrypted: boolean;
  isDigitallySigned: boolean;
  errors: string[];
};

const MAX_PAGES = 10;
const MAX_FILE_SIZE = 1024 * 1024; // 1 MiB

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

export function validatePdfFile(file: File): PdfValidationResult {
  return {
    valid: false,
    pageCount: 0,
    isEncrypted: false,
    isDigitallySigned: false,
    errors: ['Run validatePdfBytes() with the file ArrayBuffer for full validation.'],
  };
}

export async function validatePdfBytes(file: File): Promise<PdfValidationResult> {
  const errors: string[] = [];
  let pageCount = 0;
  let isEncrypted = false;
  let isDigitallySigned = false;

  if (file.size > MAX_FILE_SIZE) {
    errors.push(`File exceeds the 1 MiB maximum size (${(file.size / 1024 / 1024).toFixed(2)} MiB).`);
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // --- Magic bytes check ---
  if (bytes.length < 5 || !PDF_MAGIC.every((b, i) => bytes[i] === b)) {
    errors.push('The file is not a valid PDF (missing PDF header).');
    return { valid: false, pageCount: 0, isEncrypted: false, isDigitallySigned: false, errors };
  }

  // --- Convert to text for pattern matching (only need the last ~8KB for trailer) ---
  const decoder = new TextDecoder('latin1');
  const fullText = decoder.decode(bytes);
  const tailSize = Math.min(fullText.length, 16384);
  const tail = fullText.slice(fullText.length - tailSize);

  // --- Encryption check: /Encrypt in the trailer ---
  if (tail.includes('/Encrypt')) {
    isEncrypted = true;
    errors.push('The PDF is password-protected or encrypted. Please remove the password and re-upload.');
  }

  // --- Digital signature detection ---
  // /ByteRange is used by signature dictionaries; /SigFlags in the catalog
  // indicates document-level digital signatures.
  if (fullText.includes('/ByteRange') || fullText.includes('/SigFlags') || fullText.includes('/ADBE_PKCS7_DETACHED')) {
    isDigitallySigned = true;
  }

  // --- Page count: count /Type /Page (not /Pages) entries ---
  const pageMatches = fullText.match(/\/Type\s*\/Page[^s]/g);
  pageCount = pageMatches ? pageMatches.length : 0;

  // Fallback: look for /Count in /Pages dictionary
  if (pageCount === 0) {
    const countMatch = fullText.match(/\/Type\s*\/Pages[^]*?\/Count\s+(\d+)/);
    if (countMatch) {
      pageCount = parseInt(countMatch[1], 10);
    }
  }

  if (pageCount === 0) {
    // Could not parse — likely corrupted
    errors.push('Could not read the PDF structure. The file may be corrupted.');
  } else if (pageCount > MAX_PAGES) {
    errors.push(`The PDF has ${pageCount} pages. Maximum allowed is ${MAX_PAGES} pages.`);
  }

  return {
    valid: errors.length === 0,
    pageCount,
    isEncrypted,
    isDigitallySigned,
    errors,
  };
}

export function isPdfExtension(filename: string): boolean {
  return filename.toLowerCase().endsWith('.pdf');
}

export function checkFileSize(file: File): string | null {
  if (file.size > MAX_FILE_SIZE) {
    return `File exceeds the 1 MiB maximum size (${(file.size / 1024 / 1024).toFixed(2)} MiB).`;
  }
  return null;
}

export { MAX_PAGES, MAX_FILE_SIZE };
