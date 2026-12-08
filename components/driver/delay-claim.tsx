'use client';

import { useState } from 'react';
import { AlertTriangle, Clock, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';

export function DriverDelayClaim({ assignmentId }: { assignmentId: string }) {
  const [open, setOpen] = useState(false);
  const [claimType, setClaimType] = useState('TRAFFIC');
  const [minutes, setMinutes] = useState('30');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const delay = Number(minutes);
    if (!Number.isInteger(delay) || delay < 1 || delay > 720 || notes.trim().length < 8) {
      toast.error('Enter the delay duration and explain what happened (at least 8 characters).');
      return;
    }
    setSaving(true);
    const { error } = await supabase.rpc('submit_delivery_delay_claim', {
      p_assignment_id: assignmentId, p_claim_type: claimType, p_delay_minutes: delay,
      p_notes: notes.trim(), p_latitude: null, p_longitude: null,
    });
    setSaving(false);
    if (error) { toast.error(error.message || 'Could not submit the delay report.'); return; }
    toast.success('Delay report submitted for review. It will not change your earnings until approved.');
    setOpen(false);
    setNotes('');
  };

  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Clock className="mr-1.5 h-3.5 w-3.5" />Report delay
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Report a delivery delay</DialogTitle><DialogDescription>Report unavoidable traffic, a road closure or time spent waiting. Claims are reviewed before compensation is added.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label>Reason</Label><Select value={claimType} onValueChange={setClaimType}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>
              <SelectItem value="TRAFFIC">Heavy traffic / congestion</SelectItem>
              <SelectItem value="ROAD_CLOSURE">Road closure / diversion</SelectItem>
              <SelectItem value="SUPPLIER_WAIT">Waiting at supplier</SelectItem>
              <SelectItem value="RECIPIENT_WAIT">Recipient unavailable / waiting</SelectItem>
            </SelectContent></Select></div>
            <div className="space-y-1"><Label>Delay duration (minutes)</Label><Input type="number" min="1" max="720" step="1" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></div>
            <div className="space-y-1"><Label>What happened?</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Describe the traffic, road closure or waiting situation." /></div>
            <p className="flex items-start gap-2 text-xs text-muted-foreground"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />GPS is not used as automatic proof of a traffic jam. DairiQ reviews the report against available route history and delivery events.</p>
          </div>
          <DialogFooter><Button variant="outline" disabled={saving} onClick={() => setOpen(false)}>Cancel</Button><Button disabled={saving} onClick={() => void submit()}>{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Submit report</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
