'use client';
import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { createRecord, updateRecord } from '@/lib/offline/data-access';
import { validateMilk, logAudit, ValidationIssue } from '@/lib/validation';
import { ValidationConfirmDialog } from '@/components/validation-confirm-dialog';
import { usePreferences } from '@/lib/preferences-context';
import { farmDateKey } from '@/lib/farm-date';
import { toast } from 'sonner';

export type MilkAnimal = { id: string; tag: string; name: string; today_milk: number; avg_milk: number; status: string };

export type InitialMilkDraft = { animalId: string; date: string; session: 'Morning' | 'Afternoon' | 'Evening'; litres: number };

export function AddMilkDialog({ farmId, animals, timezone, onAdded, initialDraft }: { farmId: string; animals: MilkAnimal[]; timezone?: string | null; onAdded: () => void; initialDraft?: InitialMilkDraft }) {
  const { t } = usePreferences();
  const [animalId, setAnimalId] = useState(() => initialDraft && animals.some(a=>a.id===initialDraft.animalId && ['Lactating','Sick'].includes(a.status)) ? initialDraft.animalId : '');
  const [date, setDate] = useState(() => initialDraft?.date || farmDateKey(new Date(), timezone));
  const [session, setSession] = useState<string>(initialDraft?.session || 'Morning');
  const [litres, setLitres] = useState(initialDraft && Number.isFinite(initialDraft.litres) && initialDraft.litres>0 ? String(initialDraft.litres) : '');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingIssues, setPendingIssues] = useState<ValidationIssue[]>([]);

  const doInsert = async (reason: string) => {
    const litresNum = parseFloat(litres);
    const insertData: any = {
      farm_id: farmId,
      date,
      session,
      litres: litresNum,
      notes: notes.trim(),
    };
    if (animalId) {
      insertData.animal_id = animalId;
    }

    const { id: insertedId, queued, error: insertError } = await createRecord('milk_records', insertData);
    if (insertError) {
      setError(insertError);
      setLoading(false);
      return;
    }
    if (queued) toast.info(t('milk.savedOffline'));

    if (animalId) {
      const animal = animals.find((a) => a.id === animalId);
      if (animal) {
        const isSameDay = date === farmDateKey(new Date(), timezone);
        const newToday = isSameDay ? (Number(animal.today_milk) || 0) + litresNum : litresNum;
        const newAvg = Number(animal.avg_milk) > 0 ? (Number(animal.avg_milk) * 0.9 + litresNum * 0.1) : litresNum;
        await updateRecord('animals', animalId, { today_milk: newToday, avg_milk: newAvg });
      }
    }

    await logAudit({ farmId, tableName: 'milk_records', recordId: insertedId, action: 'INSERT', newValue: { animalId, date, session, litres } });
    setLoading(false);
    onAdded();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!litres || parseFloat(litres) <= 0) {
      setError(t('milk.enterLitres'));
      return;
    }
    setLoading(true);
    setError('');

    const result = await validateMilk({ farmId, animalId, date, session, litres, timezone });
    if (!result.canProceed) {
      setError(result.issues.filter((i) => i.level === 'BLOCK').map((i) => i.message).join(' '));
      setLoading(false);
      return;
    }
    if (result.requiresConfirmation) {
      setPendingIssues(result.issues);
      setLoading(false);
      return;
    }
    await doInsert('');
  };

  const handleConfirm = async (reason: string) => {
    setPendingIssues([]);
    setLoading(true);
    await doInsert(reason);
  };

  return (
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-h-[90vh]">
      <DialogHeader>
        <DialogTitle>{t('milk.recordMilk')}</DialogTitle>
      </DialogHeader>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="animal">{t('milk.label.animal')}</Label>
          <Select value={animalId} onValueChange={setAnimalId}>
            <SelectTrigger><SelectValue placeholder={t('milk.selectCow')} /></SelectTrigger>
            <SelectContent>
              {animals.filter((a) => a.status === 'Lactating' || a.status === 'Sick').map((a) => (
                <SelectItem key={a.id} value={a.id}>{a.tag} — {a.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="date">{t('common.date')}</Label>
            <Input id="date" type="date" max={farmDateKey(new Date(), timezone)} value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="session">{t('milk.label.session')}</Label>
            <Select value={session} onValueChange={setSession}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="Morning">{t('milk.session.Morning')}</SelectItem>
                <SelectItem value="Afternoon">{t('milk.session.Afternoon')}</SelectItem>
                <SelectItem value="Evening">{t('milk.session.Evening')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="litres">{t('milk.label.litresRequired')}</Label>
          <Input id="litres" type="number" step="0.1" value={litres} onChange={(e) => setLitres(e.target.value)} placeholder="24.2" required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="notes">{t('common.notes')}</Label>
          <Input id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('milk.notesPlaceholder')} />
        </div>
        {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('milk.saveRecord')}
        </Button>
      </form>
      <ValidationConfirmDialog
        open={pendingIssues.length > 0}
        issues={pendingIssues}
        onConfirm={handleConfirm}
        onCancel={() => setPendingIssues([])}
        loading={loading}
        title={t('milk.reviewTitle')}
      />
    </DialogContent>
  );
}

