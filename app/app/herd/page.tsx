'use client';

import { useEffect, useState, useCallback } from 'react';
import { Plus, Search, Loader2, Beef, Edit3, Trash2, Save, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from '@/components/ui/alert-dialog';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { useOffline } from '@/lib/offline/offline-context';
import { fetchRecords, createRecord, updateRecord, deleteRecord } from '@/lib/offline/data-access';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { validateAnimal, logAudit, logOverride, ValidationIssue } from '@/lib/validation';
import { ValidationConfirmDialog } from '@/components/validation-confirm-dialog';

type Animal = {
  id: string;
  tag: string;
  name: string;
  breed: string;
  sex: string;
  status: string;
  birth_date: string | null;
  weight: number;
  group_name: string;
  dam: string;
  sire: string;
  rfid: string | null;
  lactation: number;
  days_in_milk: number;
  today_milk: number;
  avg_milk: number;
  pregnant: boolean;
  expected_calving: string | null;
};

const statusOptions = ['Lactating', 'Dry', 'Heifer', 'Calf', 'Pregnant', 'Sick', 'Sold', 'Deceased'];
const breedOptions = ['Holstein Friesian', 'Jersey', 'Ayrshire', 'Guernsey', 'Friesian', 'Crossbreed', 'Other'];

export default function HerdPage() {
  const { farm, isAdmin } = useFarm();
  const { isOnline } = useOffline();
  const [animals, setAnimals] = useState<Animal[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Animal | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editAnimal, setEditAnimal] = useState<Animal | null>(null);
  const [deleteAnimal, setDeleteAnimal] = useState<Animal | null>(null);

  const fetchAnimals = useCallback(async () => {
    if (!farm) return;
    setLoading(true);
    const { data, fromCache } = await fetchRecords<Animal>('animals', farm.id, { orderBy: 'tag', ascending: true });
    setAnimals(data || []);
    setLoading(false);
    if (fromCache) {
      toast.info('Showing offline data — changes will sync when you reconnect.');
    }
  }, [farm]);

  useEffect(() => {
    fetchAnimals();
  }, [fetchAnimals]);

  const filtered = animals.filter((a) => {
    const q = search.toLowerCase();
    return !q || a.tag.toLowerCase().includes(q) || a.name.toLowerCase().includes(q) || a.breed.toLowerCase().includes(q) || a.status.toLowerCase().includes(q);
  });

  const handleDelete = async () => {
    if (!deleteAnimal || !farm) return;
    const { queued, error } = await deleteRecord('animals', deleteAnimal.id, farm.id);
    if (error) {
      toast.error(error);
      setDeleteAnimal(null);
      return;
    }
    if (queued) toast.info('Animal deletion queued — will sync when online.');
    await logAudit({ farmId: farm.id, tableName: 'animals', recordId: deleteAnimal.id, action: 'DELETE', previousValue: { tag: deleteAnimal.tag, name: deleteAnimal.name } });
    setAnimals((prev) => prev.filter((a) => a.id !== deleteAnimal.id));
    setDeleteAnimal(null);
    setSelected(null);
  };

  if (!farm) return <NoFarm />;

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Herd Management</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{animals.length} animals · {animals.filter(a => a.status === 'Lactating').length} lactating</p>
        </div>
        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogTrigger asChild>
            <Button><Plus className="h-4 w-4 mr-1.5" />Add Animal</Button>
          </DialogTrigger>
          <AddAnimalDialog farmId={farm.id} onAdded={() => { setAddOpen(false); fetchAnimals(); }} />
        </Dialog>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search by tag, name, breed, or status..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-10"
        />
      </div>

      {loading ? (
        <div className="space-y-2">
          {[...Array(5)].map((_, i) => <div key={i} className="h-14 rounded-lg bg-muted animate-pulse" />)}
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <Beef className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-muted-foreground mb-4">{animals.length === 0 ? 'No animals yet. Add your first cow to get started.' : 'No animals match your search.'}</p>
            {animals.length === 0 && (
              <Button onClick={() => setAddOpen(true)}><Plus className="h-4 w-4 mr-1.5" />Add Animal</Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/50">
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Tag</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Name</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden sm:table-cell">Breed</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Status</th>
                  <th className="text-right px-4 py-2.5 font-medium text-muted-foreground hidden sm:table-cell">Milk/L</th>
                  <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden md:table-cell">Group</th>
                  {isAdmin && <th className="text-right px-4 py-2.5 font-medium text-muted-foreground">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.map((a) => (
                  <tr
                    key={a.id}
                    onClick={() => setSelected(a)}
                    className="border-b border-border/50 cursor-pointer hover:bg-muted/50 transition-colors"
                  >
                    <td className="px-4 py-2.5 font-mono font-medium">{a.tag}</td>
                    <td className="px-4 py-2.5">{a.name || '—'}</td>
                    <td className="px-4 py-2.5 text-muted-foreground hidden sm:table-cell">{a.breed || '—'}</td>
                    <td className="px-4 py-2.5"><StatusBadge status={a.status} /></td>
                    <td className="px-4 py-2.5 text-right hidden sm:table-cell">{Number(a.today_milk) > 0 ? `${Number(a.today_milk).toFixed(1)}` : '—'}</td>
                    <td className="px-4 py-2.5 text-muted-foreground hidden md:table-cell">{a.group_name || '—'}</td>
                    {isAdmin && (
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEditAnimal(a)}>
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => setDeleteAnimal(a)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {selected && (
        <AnimalDetailDialog
          animal={selected}
          onClose={() => setSelected(null)}
          canEdit={!!isAdmin}
          onStatusChange={(id, status) => {
            setAnimals((prev) => prev.map((a) => a.id === id ? { ...a, status } : a));
            setSelected((prev) => prev ? { ...prev, status } : null);
          }}
          onEdit={() => { setEditAnimal(selected); setSelected(null); }}
          onDelete={() => { setDeleteAnimal(selected); setSelected(null); }}
        />
      )}

      {editAnimal && (
        <EditAnimalDialog
          animal={editAnimal}
          farmId={farm.id}
          onClose={() => setEditAnimal(null)}
          onSaved={(updated) => {
            setAnimals((prev) => prev.map((a) => a.id === updated.id ? { ...a, ...updated } : a));
            setEditAnimal(null);
          }}
        />
      )}

      <AlertDialog open={!!deleteAnimal} onOpenChange={(open) => !open && setDeleteAnimal(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Animal</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete {deleteAnimal?.name || 'Unnamed'} (#{deleteAnimal?.tag})? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function AddAnimalDialog({ farmId, onAdded }: { farmId: string; onAdded: () => void }) {
  const [tag, setTag] = useState('');
  const [name, setName] = useState('');
  const [breed, setBreed] = useState('Holstein Friesian');
  const [sex, setSex] = useState('F');
  const [status, setStatus] = useState('Lactating');
  const [birthDate, setBirthDate] = useState('');
  const [weight, setWeight] = useState('');
  const [group, setGroup] = useState('');
  const [dam, setDam] = useState('');
  const [sire, setSire] = useState('');
  const [rfid, setRfid] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingIssues, setPendingIssues] = useState<ValidationIssue[]>([]);

  const doInsert = async (reason: string) => {
    const payload = {
      farm_id: farmId,
      tag: tag.trim(),
      name: name.trim(),
      breed,
      sex,
      status,
      birth_date: birthDate || null,
      weight: weight ? parseFloat(weight) : 0,
      group_name: group.trim(),
      dam: dam.trim(),
      sire: sire.trim(),
      rfid: rfid.trim() || null,
    };
    const { id, data: inserted, queued, error: createErr } = await createRecord('animals', payload);
    if (createErr) {
      setError(createErr);
      setLoading(false);
      return;
    }
    if (queued) toast.info('Animal saved offline — will sync when you reconnect.');
    await logAudit({ farmId, tableName: 'animals', recordId: id, action: 'INSERT', newValue: { tag, name, breed, sex, status, birthDate, weight, rfid } });
    if (reason) {
      await logOverride({ farmId, tableName: 'animals', recordId: id, validationType: 'CONFIRM', ruleName: 'override', reason });
    }
    setLoading(false);
    onAdded();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const missing: string[] = [];
    if (!tag.trim()) missing.push('Tag Number');
    if (!name.trim()) missing.push('Name');
    if (!breed.trim()) missing.push('Breed');
    if (!sex) missing.push('Sex');
    if (!status) missing.push('Status');
    if (!birthDate) missing.push('Birth Date');
    if (!weight) missing.push('Weight');
    if (!group.trim()) missing.push('Group');
    if (!dam.trim()) missing.push('Dam');
    if (!sire.trim()) missing.push('Sire');
    if (missing.length > 0) {
      setError('Please fill in all required fields: ' + missing.join(', '));
      return;
    }
    setLoading(true);
    setError('');
    const result = await validateAnimal({ farmId, tag, name, breed, sex, status, birthDate, weight, rfid, group, dam, sire });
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
    <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Add Animal</DialogTitle>
      </DialogHeader>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="tag">Tag Number *</Label>
            <Input id="tag" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="A104" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="name">Name *</Label>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Bella" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="breed">Breed *</Label>
            <Select value={breed} onValueChange={setBreed}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {breedOptions.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="sex">Sex *</Label>
            <Select value={sex} onValueChange={setSex}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="F">Female</SelectItem>
                <SelectItem value="M">Male</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="status">Status *</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {statusOptions.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="weight">Weight (kg) *</Label>
            <Input id="weight" type="number" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="580" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="birthDate">Birth Date *</Label>
            <Input id="birthDate" type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="group">Group *</Label>
            <Input id="group" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Milking Herd" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="dam">Dam (Mother Tag) *</Label>
            <Input id="dam" value={dam} onChange={(e) => setDam(e.target.value)} placeholder="A089" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sire">Sire (Father) *</Label>
            <Input id="sire" value={sire} onChange={(e) => setSire(e.target.value)} placeholder="HF-2201" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="rfid">RFID (optional)</Label>
            <Input id="rfid" value={rfid} onChange={(e) => setRfid(e.target.value)} placeholder="985-121-0034" />
          </div>
        </div>
        {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
        <div className="flex gap-2 justify-end">
          <Button type="submit" disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Add Animal'}
          </Button>
        </div>
      </form>
      <ValidationConfirmDialog
        open={pendingIssues.length > 0}
        issues={pendingIssues}
        onConfirm={handleConfirm}
        onCancel={() => setPendingIssues([])}
        loading={loading}
        title="Review Animal Details"
      />
    </DialogContent>
  );
}

function EditAnimalDialog({ animal, farmId, onClose, onSaved }: { animal: Animal; farmId: string; onClose: () => void; onSaved: (updated: Partial<Animal>) => void }) {
  const [tag, setTag] = useState(animal.tag);
  const [name, setName] = useState(animal.name);
  const [breed, setBreed] = useState(animal.breed);
  const [sex, setSex] = useState(animal.sex);
  const [status, setStatus] = useState(animal.status);
  const [birthDate, setBirthDate] = useState(animal.birth_date || '');
  const [weight, setWeight] = useState(String(animal.weight || ''));
  const [group, setGroup] = useState(animal.group_name || '');
  const [dam, setDam] = useState(animal.dam || '');
  const [sire, setSire] = useState(animal.sire || '');
  const [rfid, setRfid] = useState(animal.rfid || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    const updates = {
      tag: tag.trim(),
      name: name.trim(),
      breed,
      sex,
      status,
      birth_date: birthDate || null,
      weight: weight ? parseFloat(weight) : 0,
      group_name: group.trim(),
      dam: dam.trim(),
      sire: sire.trim(),
      rfid: rfid.trim() || null,
    };
    const { data, queued, error: updateErr } = await updateRecord('animals', animal.id, updates);
    if (updateErr) {
      setError(updateErr);
      setLoading(false);
      return;
    }
    if (queued) toast.info('Changes saved offline — will sync when you reconnect.');
    await logAudit({ farmId, tableName: 'animals', recordId: animal.id, action: 'UPDATE', previousValue: animal, newValue: updates });
    setLoading(false);
    onSaved(data || updates);
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Animal</DialogTitle>
          <DialogDescription>Update details for {animal.name || 'Unnamed'} (#{animal.tag})</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="edit-tag">Tag Number *</Label>
              <Input id="edit-tag" value={tag} onChange={(e) => setTag(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-name">Name *</Label>
              <Input id="edit-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-breed">Breed *</Label>
              <Select value={breed} onValueChange={setBreed}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {breedOptions.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-sex">Sex *</Label>
              <Select value={sex} onValueChange={setSex}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="F">Female</SelectItem>
                  <SelectItem value="M">Male</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-status">Status *</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {statusOptions.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-weight">Weight (kg) *</Label>
              <Input id="edit-weight" type="number" value={weight} onChange={(e) => setWeight(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-birthDate">Birth Date *</Label>
              <Input id="edit-birthDate" type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-group">Group *</Label>
              <Input id="edit-group" value={group} onChange={(e) => setGroup(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-dam">Dam (Mother Tag) *</Label>
              <Input id="edit-dam" value={dam} onChange={(e) => setDam(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-sire">Sire (Father) *</Label>
              <Input id="edit-sire" value={sire} onChange={(e) => setSire(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-rfid">RFID (optional)</Label>
              <Input id="edit-rfid" value={rfid} onChange={(e) => setRfid(e.target.value)} />
            </div>
          </div>
          {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
          <div className="flex gap-2 justify-end">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}
              Save Changes
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AnimalDetailDialog({ animal, onClose, onStatusChange, canEdit, onEdit, onDelete }: {
  animal: Animal;
  onClose: () => void;
  onStatusChange: (id: string, status: string) => void;
  canEdit: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [editStatus, setEditStatus] = useState(false);
  const [newStatus, setNewStatus] = useState(animal.status);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (newStatus === animal.status) { setEditStatus(false); return; }
    setSaving(true);
    const { queued } = await updateRecord('animals', animal.id, { status: newStatus });
    if (queued) toast.info('Status change saved offline — will sync when you reconnect.');
    setSaving(false);
    setEditStatus(false);
    onStatusChange(animal.id, newStatus);
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            {animal.name || 'Unnamed'}
            <span className="font-mono text-sm text-muted-foreground">#{animal.tag}</span>
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            {editStatus ? (
              <div className="flex items-center gap-2 w-full">
                <Select value={newStatus} onValueChange={setNewStatus}>
                  <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {statusOptions.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Button size="sm" onClick={handleSave} disabled={saving}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1" />}
                  Save
                </Button>
                <Button size="sm" variant="ghost" onClick={() => { setEditStatus(false); setNewStatus(animal.status); }}>
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <>
                <StatusBadge status={animal.status} />
                {canEdit && (
                  <Button size="sm" variant="ghost" onClick={() => setEditStatus(true)}>
                    <Edit3 className="h-3.5 w-3.5 mr-1" />Update Status
                  </Button>
                )}
              </>
            )}
            <Badge variant="outline">{animal.breed}</Badge>
            <Badge variant="outline">{animal.sex === 'F' ? 'Female' : 'Male'}</Badge>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <InfoBox label="Lactation" value={animal.lactation ? `#${animal.lactation}` : '—'} />
            <InfoBox label="Days in Milk" value={animal.days_in_milk ? String(animal.days_in_milk) : '—'} />
            <InfoBox label="Today's Milk" value={Number(animal.today_milk) > 0 ? `${Number(animal.today_milk).toFixed(1)}L` : '—'} />
            <InfoBox label="Avg Milk" value={Number(animal.avg_milk) > 0 ? `${Number(animal.avg_milk).toFixed(1)}L` : '—'} />
            <InfoBox label="Weight" value={animal.weight ? `${Number(animal.weight)}kg` : '—'} />
            <InfoBox label="Birth Date" value={animal.birth_date || '—'} />
            <InfoBox label="Group" value={animal.group_name || '—'} />
            <InfoBox label="Dam" value={animal.dam || '—'} />
            <InfoBox label="Sire" value={animal.sire || '—'} />
          </div>
          {animal.pregnant && animal.expected_calving && (
            <div className="rounded-lg bg-accent/10 p-3">
              <p className="text-xs text-muted-foreground">Expected Calving</p>
              <p className="font-semibold mt-0.5">{animal.expected_calving}</p>
            </div>
          )}
          {canEdit && (
            <div className="flex gap-2 pt-2 border-t border-border">
              <Button variant="outline" size="sm" onClick={onEdit}>
                <Edit3 className="h-4 w-4 mr-1.5" />Edit Details
              </Button>
              <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={onDelete}>
                <Trash2 className="h-4 w-4 mr-1.5" />Delete
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function InfoBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-muted/50 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-semibold mt-0.5">{value}</p>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    Lactating: 'bg-success/10 text-success border-success/20',
    Dry: 'bg-muted text-muted-foreground border-border',
    Heifer: 'bg-chart-3/10 text-chart-3 border-chart-3/20',
    Calf: 'bg-chart-4/10 text-chart-4 border-chart-4/20',
    Pregnant: 'bg-accent/10 text-accent-foreground border-accent/20',
    Sick: 'bg-destructive/10 text-destructive border-destructive/20',
    Sold: 'bg-muted text-muted-foreground border-border',
  };
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium', styles[status] || styles.Dry)}>
      {status}
    </span>
  );
}

function NoFarm() {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <Beef className="h-12 w-12 text-muted-foreground mb-4" />
      <h2 className="font-display text-xl font-semibold mb-2">No farm yet</h2>
      <p className="text-muted-foreground">Create a farm in settings to start managing your herd.</p>
    </div>
  );
}
