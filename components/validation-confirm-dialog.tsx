'use client';

import { AlertTriangle, CheckCircle2, ShieldAlert, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { ValidationIssue } from '@/lib/validation';

type Props = {
  open: boolean;
  issues: ValidationIssue[];
  onConfirm: (reason: string) => void;
  onCancel: () => void;
  loading?: boolean;
  title?: string;
};

export function ValidationConfirmDialog({ open, issues, onConfirm, onCancel, loading, title }: Props) {
  const hasConfirm = issues.some((i) => i.level === 'CONFIRM');
  const hasWarn = issues.some((i) => i.level === 'WARN');

  const confirmIssues = issues.filter((i) => i.level === 'CONFIRM');
  const warnIssues = issues.filter((i) => i.level === 'WARN');

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-warning" />
            {title || 'Please Review'}
          </DialogTitle>
          <DialogDescription>
            Some values need your confirmation before saving.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {confirmIssues.map((issue, i) => (
            <div key={`c-${i}`} className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/5 p-3">
              <AlertTriangle className="h-4 w-4 text-warning shrink-0 mt-0.5" />
              <p className="text-sm">{issue.message}</p>
            </div>
          ))}
          {warnIssues.map((issue, i) => (
            <div key={`w-${i}`} className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/50 p-3">
              <CheckCircle2 className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
              <p className="text-sm text-muted-foreground">{issue.message}</p>
            </div>
          ))}
        </div>

        {hasConfirm && (
          <div className="space-y-2">
            <Label htmlFor="override-reason">Reason for override (optional)</Label>
            <Textarea
              id="override-reason"
              placeholder="Explain why this value is correct..."
              rows={2}
            />
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={(e) => {
            const reason = (e.currentTarget.parentElement?.previousElementSibling?.querySelector('textarea') as HTMLTextAreaElement)?.value || '';
            onConfirm(reason);
          }} disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : hasConfirm ? 'Confirm & Save' : 'Continue'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
