/** Normalise human-entered phone numbers without allowing USSD, URI or extension injection. */
export function normaliseContactPhone(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const phone = value.trim().replace(/[\s().-]/g, '');
  return /^\+?[0-9]{7,15}$/.test(phone) ? phone : null;
}

export function contactPhoneHref(value: string | null | undefined): string | null {
  const phone = normaliseContactPhone(value);
  return phone ? 'tel:' + phone : null;
}

/** Older queue responses used recipient_phone for the supplier contact. Never dial it as a buyer number. */
export function mapDriverQueueContacts<T extends { recipient_phone: string | null; supplier_phone?: string | null }>(row: T) {
  if (!Object.prototype.hasOwnProperty.call(row, 'supplier_phone')) {
    return { ...row, supplier_phone: normaliseContactPhone(row.recipient_phone), recipient_phone: null };
  }
  return { ...row, supplier_phone: normaliseContactPhone(row.supplier_phone), recipient_phone: normaliseContactPhone(row.recipient_phone) };
}
