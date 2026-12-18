import type { DriverKycDocument, DriverVehicleType } from '@/lib/marketplace';

export type DocumentType = DriverKycDocument['document_type'];
export const DOCUMENT_TYPES: readonly DocumentType[] = [
  'national-id-front', 'national-id-back', 'driving-licence',
  'vehicle-logbook', 'vehicle-photo', 'driver-selfie',
];
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export function isPhoto(type: DocumentType) { return type === 'vehicle-photo' || type === 'driver-selfie'; }
export function isRequired(type: DocumentType, vehicle: DriverVehicleType) {
  return vehicle !== 'BICYCLE' || !['driving-licence', 'vehicle-logbook'].includes(type);
}
export function acceptedTypes(type: DocumentType) { return isPhoto(type) ? IMAGE_TYPES : [...IMAGE_TYPES, 'application/pdf']; }
export function validateDocument(type: DocumentType, file: Pick<File, 'type'|'size'>) {
  if (!DOCUMENT_TYPES.includes(type) || !acceptedTypes(type).includes(file.type)) return 'fileType';
  if (file.size <= 0) return 'emptyFile';
  if (file.size > MAX_DOCUMENT_BYTES) return 'fileSize';
  return null;
}
export function documentExtension(mime: string) {
  return ({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'} as Record<string,string>)[mime] ?? null;
}
export function latestDocuments<T extends Pick<DriverKycDocument,'id'|'document_type'|'created_at'>>(documents: T[]): Map<DocumentType,T[]> {
  const result = new Map<DocumentType,T[]>();
  for (const doc of documents) {
    const list = result.get(doc.document_type) ?? [];
    list.push(doc); result.set(doc.document_type,list);
  }
  for (const list of result.values()) list.sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||b.id.localeCompare(a.id));
  return result;
}
export function submittedAfterReview(createdAt: string, verifiedAt: string | null) {
  return !!verifiedAt && Date.parse(createdAt) > Date.parse(verifiedAt);
}
