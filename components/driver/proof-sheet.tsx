'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Camera, CheckCircle2, FileSignature, ImagePlus, Loader2, Package, RotateCcw, ShieldCheck, Upload, WifiOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { usePreferences } from '@/lib/preferences-context';
import {
  submitDeliveryProof, uploadDeliveryProofFile,
  type DeliveryProof, type DeliveryProofType, type DriverQueueItem,
} from '@/lib/marketplace';
import { SignaturePad } from '@/components/driver/signature-pad';
import {
  MAX_PROOF_BYTES, SLIP_ACCEPT, compressImage, formatBytes, isAllowedSlipType, userFacingError,
} from '@/components/driver/proof-utils';

const TYPES: DeliveryProofType[] = ['RECIPIENT_NAME', 'SIGNATURE', 'PHOTO', 'OTP', 'GATE_NOTE'];
const ICONS: Record<DeliveryProofType, typeof Camera> = {
  RECIPIENT_NAME: Package, SIGNATURE: FileSignature, PHOTO: Camera, OTP: ShieldCheck, GATE_NOTE: FileSignature,
};
const HINTS: Record<DeliveryProofType, string> = {
  RECIPIENT_NAME: 'Who received the goods',
  SIGNATURE: 'Signature or signed slip',
  PHOTO: 'Photo of the delivered goods',
  OTP: 'Name of the person with the code',
  GATE_NOTE: 'Where you left the goods',
};

type Form = {
  type: DeliveryProofType;
  name: string;
  relationship: string;
  phone: string;
  notes: string;
  photo: File | null;
  sigMode: 'pad' | 'slip';
  sigPad: File | null;
  slip: File | null;
};
type Field = 'name' | 'photo' | 'signature' | 'note' | 'phone';

const EMPTY: Form = {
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

const ERROR_TEXT: Record<string, string> = {
  'err.name': 'Enter the name of the person who received the goods.',
  'err.photo': 'Take or choose a photo of the delivered goods.',
  'err.signature': 'Ask the recipient to sign, or upload the signed slip.',
  'err.note': 'Add a note about where you left the goods.',
  'err.phone': 'Enter a valid phone number, or leave it blank.',
  'err.size': 'This file is larger than 15 MB. Choose a smaller one.',
  'err.type': 'Use a JPEG, PNG, WebP, HEIC or PDF file.',
};

type Props = {
  /** The job the proof is for. The sheet is open while `open` is true. */
  item: DriverQueueItem | null;
  open: boolean;
  driverId: string;
  existing: DeliveryProof | null;
  online: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void> | void;
  onViewExisting: (proof: DeliveryProof) => void;
};

export function DriverProofSheet({ item, open, driverId, existing, online, onOpenChange, onSaved, onViewExisting }: Props) {
  const { t } = usePreferences();
  const uid = useId();
  const [form, setForm] = useState<Form>(EMPTY);
  const [forId, setForId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [sigUrl, setSigUrl] = useState<string | null>(null);
  const uploaded = useRef<{ file: File; path: string } | null>(null);
  const compressed = useRef<{ source: File; result: File } | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const busy = status !== null;
  const tr = useCallback((key: string, fallback: string) => t(`mp.drv.proof.${key}`, undefined, fallback), [t]);
  const err = (code?: string) => (code ? tr(code, ERROR_TEXT[code] ?? code) : undefined);

  // A new job starts with a clean form; closing and reopening the same job keeps the draft.
  useEffect(() => {
    if (item && item.assignment_id !== forId) {
      setForm(EMPTY); setErrors({}); setSubmitError(null); setForId(item.assignment_id);
      uploaded.current = null; compressed.current = null;
    }
  }, [item, forId]);

  useEffect(() => {
    if (!form.photo) { setPhotoUrl(null); return; }
    const url = URL.createObjectURL(form.photo);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [form.photo]);

  useEffect(() => {
    if (!form.sigPad) { setSigUrl(null); return; }
    const url = URL.createObjectURL(form.sigPad);
    setSigUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [form.sigPad]);

  const patch = (next: Partial<Form>) => {
    setForm((prev) => ({ ...prev, ...next }));
    setErrors({});
    setSubmitError(null);
  };

  const pickPhoto = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { setErrors({ photo: 'err.type' }); return; }
    patch({ photo: file });
  };

  const pickSlip = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (file) patch({ slip: file, sigMode: 'slip' });
  };

  const focusFirst = (found: Partial<Record<Field, string>>) => {
    const order: Field[] = ['name', 'photo', 'signature', 'note', 'phone'];
    const first = order.find((key) => found[key]);
    if (first) requestAnimationFrame(() => document.getElementById(`${uid}-${first}`)?.focus());
  };

  const save = async () => {
    if (!item || busy) return;
    const found = validateProof(form);
    setErrors(found);
    if (Object.keys(found).length) { focusFirst(found); return; }
    setSubmitError(null);
    try {
      let photoPath: string | undefined;
      let signaturePath: string | undefined;
      let source: File | null = null;
      let kind: 'photo' | 'signature' = 'photo';

      if (form.type === 'PHOTO' && form.photo) {
        setStatus(tr('preparing', 'Preparing photo…'));
        if (compressed.current?.source !== form.photo) {
          compressed.current = { source: form.photo, result: await compressImage(form.photo) };
        }
        source = compressed.current.result;
        kind = 'photo';
      } else if (form.type === 'SIGNATURE') {
        source = form.sigMode === 'pad' ? form.sigPad : form.slip;
        kind = 'signature';
      }

      if (source) {
        if (source.size > MAX_PROOF_BYTES) { setErrors({ [kind === 'photo' ? 'photo' : 'signature']: 'err.size' }); setStatus(null); return; }
        let path = uploaded.current?.file === source ? uploaded.current.path : null;
        if (!path) {
          setStatus(tr('uploading', 'Uploading…'));
          path = await uploadDeliveryProofFile(driverId, item.assignment_id, source, kind);
          uploaded.current = { file: source, path };
        }
        if (kind === 'photo') photoPath = path; else signaturePath = path;
      }

      setStatus(tr('saving', 'Saving…'));
      await submitDeliveryProof({
        assignmentId: item.assignment_id,
        proofType: form.type,
        recipientName: form.type === 'GATE_NOTE' ? undefined : form.name.trim() || undefined,
        recipientRelationship: form.type === 'GATE_NOTE' ? undefined : form.relationship.trim() || undefined,
        recipientPhone: form.type === 'GATE_NOTE' ? undefined : form.phone.trim() || undefined,
        signaturePath, photoPath,
        notes: form.notes.trim() || undefined,
      });

      toast.success(tr('next', 'Proof saved. Slide to complete the delivery.'));
      setForm(EMPTY); uploaded.current = null; compressed.current = null; setForId(null);
      onOpenChange(false);
      await onSaved();
    } catch (error) {
      setSubmitError(userFacingError(error, t('mp.drv.proofFailed')));
    } finally {
      setStatus(null);
    }
  };

  const type = form.type;
  const showName = type !== 'GATE_NOTE';
  const nameRequired = type === 'RECIPIENT_NAME' || type === 'OTP';

  return (
    <Sheet open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <SheetContent side="bottom" className="mx-auto flex max-h-[94dvh] w-full max-w-lg flex-col gap-0 rounded-t-3xl p-0">
        <SheetHeader className="space-y-1 border-b border-border px-5 pb-3 pt-5 text-left">
          <SheetTitle className="font-display text-xl">{t('mp.drv.proofTitle')}</SheetTitle>
          <SheetDescription>{item ? `${item.order_number} · ${item.supplier_name}` : t('mp.drv.proofBody')}</SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {existing && (
            <div className="rounded-xl border border-success/25 bg-success/5 p-3 text-sm">
              <p className="flex items-center gap-2 font-medium text-success">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> {t('mp.drv.proofRecorded')}
              </p>
              {existing.recipient_name && <p className="mt-1 text-muted-foreground">{t('mp.sd.proofRecipient')}: {existing.recipient_name}</p>}
              {(existing.photo_path || existing.signature_path) && (
                <button type="button" className="mt-1 min-h-touch font-medium text-primary hover:underline" onClick={() => onViewExisting(existing)}>
                  {t('mp.sd.viewProof')}
                </button>
              )}
              <p className="mt-1 text-xs text-muted-foreground">{tr('replaces', 'Saving again replaces these details.')}</p>
            </div>
          )}

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('mp.drv.proofType')}</legend>
            <div className="grid grid-cols-2 gap-2">
              {TYPES.map((option) => {
                const Icon = ICONS[option];
                const selected = type === option;
                return (
                  <label
                    key={option}
                    className={cn(
                      'flex min-h-[4.5rem] cursor-pointer flex-col gap-1 rounded-xl border p-3 text-sm transition-colors focus-within:ring-2 focus-within:ring-ring last:col-span-2',
                      selected ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border hover:bg-muted/50'
                    )}
                  >
                    <input type="radio" name={`${uid}-type`} value={option} checked={selected} onChange={() => patch({ type: option })} className="sr-only" />
                    <span className="flex items-center gap-2 font-medium"><Icon className="h-4 w-4" aria-hidden="true" />{t(`mp.drv.proof.${option}`)}</span>
                    <span className="text-xs text-muted-foreground">{tr(`hint.${option}`, HINTS[option])}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {type === 'PHOTO' && (
            <div className="space-y-2">
              {photoUrl ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photoUrl} alt={tr('photoAlt', 'Preview of the delivery photo')} className="max-h-64 w-full rounded-xl border border-border object-cover" />
                  <p className="text-xs text-muted-foreground">{form.photo?.name} · {form.photo ? formatBytes(form.photo.size) : ''}</p>
                </>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                <Button id={`${uid}-photo`} type="button" className="min-h-touch" variant={photoUrl ? 'outline' : 'default'} aria-invalid={Boolean(errors.photo)} onClick={() => cameraRef.current?.click()}>
                  {photoUrl ? <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" /> : <Camera className="mr-2 h-4 w-4" aria-hidden="true" />}
                  {photoUrl ? tr('retake', 'Retake') : tr('takePhoto', 'Take photo')}
                </Button>
                <Button type="button" variant="outline" className="min-h-touch" onClick={() => galleryRef.current?.click()}>
                  <ImagePlus className="mr-2 h-4 w-4" aria-hidden="true" />{tr('gallery', 'Choose photo')}
                </Button>
              </div>
              <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} onChange={pickPhoto} />
              <input ref={galleryRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={pickPhoto} />
              {errors.photo && <p role="alert" className="text-sm text-destructive">{err(errors.photo)}</p>}
            </div>
          )}

          {type === 'SIGNATURE' && (
            <div className="space-y-2">
              {form.sigMode === 'pad' ? (
                sigUrl ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={sigUrl} alt={tr('sigAlt', 'Captured signature')} className="w-full rounded-xl border border-border bg-white" />
                    <Button type="button" variant="outline" className="min-h-touch" onClick={() => patch({ sigPad: null })}>
                      <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />{tr('redo', 'Sign again')}
                    </Button>
                  </>
                ) : (
                  <SignaturePad onChange={(file) => patch({ sigPad: file })} hint={tr('signHere', 'Sign here with a finger')} clearLabel={tr('clear', 'Clear')} ariaLabel={tr('padLabel', 'Signature pad')} />
                )
              ) : (
                <div className="rounded-xl border border-border p-3 text-sm">
                  <p className="font-medium">{form.slip?.name}</p>
                  <p className="text-xs text-muted-foreground">{form.slip ? formatBytes(form.slip.size) : ''}</p>
                  <button type="button" className="mt-1 min-h-touch font-medium text-primary hover:underline" onClick={() => patch({ sigMode: 'pad', slip: null })}>
                    {tr('usePad', 'Sign on the phone instead')}
                  </button>
                </div>
              )}
              {form.sigMode === 'pad' && (
                <label className="inline-flex min-h-touch cursor-pointer items-center gap-2 text-sm font-medium text-primary hover:underline">
                  <Upload className="h-4 w-4" aria-hidden="true" />{tr('uploadSlip', 'Or upload a signed slip')}
                  <input id={`${uid}-signature`} type="file" accept={SLIP_ACCEPT} className="sr-only" onChange={pickSlip} />
                </label>
              )}
              {errors.signature && <p id={`${uid}-signature-err`} role="alert" className="text-sm text-destructive">{err(errors.signature)}</p>}
            </div>
          )}

          {showName && (
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-name`}>{t('mp.drv.recipientName')}{nameRequired && <span aria-hidden="true" className="text-destructive"> *</span>}</Label>
              <Input id={`${uid}-name`} className="min-h-touch" autoComplete="off" value={form.name} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? `${uid}-name-err` : undefined} onChange={(e) => patch({ name: e.target.value })} />
              {errors.name && <p id={`${uid}-name-err`} role="alert" className="text-sm text-destructive">{err(errors.name)}</p>}
            </div>
          )}

          {showName && (
            <details className="group rounded-xl border border-border px-3">
              <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between text-sm font-medium [&::-webkit-details-marker]:hidden">
                {tr('more', 'More details (optional)')}
              </summary>
              <div className="space-y-3 pb-3">
                <div className="space-y-1.5">
                  <Label htmlFor={`${uid}-rel`}>{t('mp.drv.recipientRelationship')}</Label>
                  <Input id={`${uid}-rel`} className="min-h-touch" placeholder={t('mp.drv.recipientRelationshipPlaceholder')} value={form.relationship} onChange={(e) => patch({ relationship: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${uid}-phone`}>{t('mp.drv.recipientPhone')}</Label>
                  <Input id={`${uid}-phone`} className="min-h-touch" inputMode="tel" autoComplete="off" value={form.phone} aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? `${uid}-phone-err` : undefined} onChange={(e) => patch({ phone: e.target.value })} />
                  {errors.phone && <p id={`${uid}-phone-err`} role="alert" className="text-sm text-destructive">{err(errors.phone)}</p>}
                </div>
              </div>
            </details>
          )}

          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-note`}>{t('mp.drv.proofNotes')}{type === 'GATE_NOTE' && <span aria-hidden="true" className="text-destructive"> *</span>}</Label>
            <Textarea id={`${uid}-note`} rows={3} placeholder={t('mp.drv.proofNotesPlaceholder')} value={form.notes} aria-invalid={Boolean(errors.note)} aria-describedby={errors.note ? `${uid}-note-err` : undefined} onChange={(e) => patch({ notes: e.target.value })} />
            {errors.note && <p id={`${uid}-note-err`} role="alert" className="text-sm text-destructive">{err(errors.note)}</p>}
          </div>
        </div>

        <div className="space-y-2 border-t border-border bg-background px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
          {!online && (
            <p role="status" className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-sm">
              <WifiOff className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />{tr('offline', 'Reconnect to save. Your entries are kept.')}
            </p>
          )}
          {submitError && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{submitError}</p>}
          <Button type="button" className="h-14 w-full text-base" disabled={busy || !online} onClick={save}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />}
            {busy ? status : existing ? tr('update', 'Update proof') : tr('save', 'Save proof')}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
