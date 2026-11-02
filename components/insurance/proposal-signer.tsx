'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileText, Loader2, PenTool, CheckCircle2, AlertCircle, Upload, Eye,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import {
  uploadDocument, deleteDocument, fetchApplicationAnimals,
  type InsuranceApplication, type InsuranceAnimal, type InsuranceDocument,
} from '@/lib/insurance';
import {
  generateProposalPdf, generateSignedProposalPdf, blobToFile, validateProposal,
} from '@/lib/proposal-pdf';
import { SignaturePad } from './signature-pad';

type Stage = 'idle' | 'generating' | 'reviewing' | 'signing' | 'uploading' | 'done';

export function ProposalSigner({
  application,
  farmName,
  existingDoc,
  onSigned,
}: {
  application: InsuranceApplication;
  farmName: string;
  existingDoc?: InsuranceDocument | undefined;
  onSigned: () => void;
}) {
  const { user } = useAuth();
  const [stage, setStage] = useState<Stage>('idle');
  const [animals, setAnimals] = useState<InsuranceAnimal[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [unsignedBlob, setUnsignedBlob] = useState<Blob | null>(null);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [signedByName, setSignedByName] = useState('');
  const [confirmedAccuracy, setConfirmedAccuracy] = useState(false);
  const [authorisedSharing, setAuthorisedSharing] = useState(false);

  const isAlreadySigned = application.proposal_signed || existingDoc?.upload_status === 'confirmed';

  const loadAnimals = useCallback(async () => {
    const a = await fetchApplicationAnimals(application.id);
    setAnimals(a);
  }, [application.id]);

  // Detect if application data changed after signing — invalidate the previous signature
  const signatureInvalidated = useMemo(() => {
    if (!application.proposal_signed) return false;
    if (!application.signed_at || !application.updated_at) return false;
    return new Date(application.updated_at) > new Date(application.signed_at);
  }, [application.proposal_signed, application.signed_at, application.updated_at]);

  useEffect(() => {
    loadAnimals();
    const d = application.declarations as Record<string, unknown>;
    setSignedByName(String(d.accepted_by || ''));
  }, [loadAnimals, application]);

  const handleGenerate = async () => {
    setStage('generating');
    try {
      if (animals.length === 0) await loadAnimals();
      // Check for missing mandatory fields before generating a submission-ready proposal
      const issues = validateProposal({ application, animals, farmName });
      if (issues.length > 0) {
        toast.warning(`Proposal has ${issues.length} incomplete mandatory field(s). The PDF will be generated but cannot be submitted until these are resolved.`);
      }
      const blob = generateProposalPdf({ application, animals, farmName });
      setUnsignedBlob(blob);
      const url = URL.createObjectURL(blob);
      setPreviewUrl(url);
      setStage('reviewing');
    } catch (err) {
      toast.error(`Failed to generate proposal: ${(err as Error).message}`);
      setStage('idle');
    }
  };

  const handleProceedToSign = () => {
    setStage('signing');
  };

  const handleSign = async () => {
    if (!signatureDataUrl) {
      toast.error('Please provide your signature');
      return;
    }
    if (!signedByName.trim()) {
      toast.error('Please enter your name');
      return;
    }
    if (!confirmedAccuracy || !authorisedSharing) {
      toast.error('Please confirm both declarations to proceed');
      return;
    }

    setStage('uploading');
    try {
      const signedAt = new Date().toLocaleString('en-GB', {
        year: 'numeric', month: 'long', day: 'numeric',
        hour: '2-digit', minute: '2-digit',
      });

      // Generate signed PDF
      const signedBlob = generateSignedProposalPdf(
        { application, animals, farmName },
        {
          signatureDataUrl,
          signedByName: signedByName.trim(),
          signedAt,
          applicationReference: application.application_reference,
        },
      );

      // Check file size (1 MiB limit)
      if (signedBlob.size > 1024 * 1024) {
        toast.error('The signed proposal exceeds the 1 MB limit. Please contact support.');
        setStage('signing');
        return;
      }

      // Store unsigned version
      const unsignedPath = `${application.id}/proposal-unsigned-${Date.now()}.pdf`;
      const unsignedFile = await blobToFile(unsignedBlob!, `proposal-unsigned-${application.application_reference}.pdf`);
      const { error: unsignedErr } = await supabase
        .storage
        .from('insurance-documents')
        .upload(unsignedPath, unsignedFile, { contentType: 'application/pdf' });
      if (unsignedErr) throw new Error(`Failed to store unsigned proposal: ${unsignedErr.message}`);

      // Store signed version
      const signedPath = `${application.id}/proposal-signed-${Date.now()}.pdf`;
      const signedFile = await blobToFile(signedBlob, `proposal-signed-${application.application_reference}.pdf`);
      const { error: signedErr } = await supabase
        .storage
        .from('insurance-documents')
        .upload(signedPath, signedFile, { contentType: 'application/pdf' });
      if (signedErr) throw new Error(`Failed to store signed proposal: ${signedErr.message}`);

      // Update application with signing audit trail
      const { error: updateErr } = await supabase
        .from('insurance_applications')
        .update({
          proposal_signed: true,
          signed_by_user_id: user?.id || null,
          signed_by_name: signedByName.trim(),
          signed_at: new Date().toISOString(),
          signature_application_reference: application.application_reference,
          unsigned_proposal_path: unsignedPath,
          signed_proposal_path: signedPath,
        })
        .eq('id', application.id);
      if (updateErr) throw new Error(`Failed to record signing: ${updateErr.message}`);

      // Replace existing signed_proposal document if any
      if (existingDoc) {
        await deleteDocument(existingDoc.id);
      }

      // Upload signed PDF to Modela as signed_proposal document type
      await uploadDocument(application.id, signedPath, signedFile.name, signedFile.size, 'signed_proposal');

      setStage('done');
      toast.success('Proposal signed and uploaded to insurer');
      onSigned();
    } catch (err) {
      toast.error(`Signing failed: ${(err as Error).message}`);
      setStage('signing');
    }
  };

  const handleClose = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setUnsignedBlob(null);
    setSignatureDataUrl(null);
    setStage('idle');
  };

  // If already signed and confirmed (and not invalidated), show a completion card
  if (isAlreadySigned && stage === 'idle' && !signatureInvalidated) {
    return (
      <Card className="border-success/30 bg-success/5">
        <CardContent className="pt-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-success shrink-0 mt-0.5" />
            <div className="flex-1 space-y-1">
              <p className="text-sm font-medium">Proposal signed and uploaded</p>
              <p className="text-xs text-muted-foreground">
                Signed by {application.signed_by_name || 'applicant'}
                {application.signed_at ? ` on ${new Date(application.signed_at).toLocaleDateString()}` : ''}
              </p>
              {existingDoc?.upload_status === 'confirmed' && (
                <p className="text-xs text-success">Confirmed by insurer</p>
              )}
              {existingDoc?.upload_status === 'rejected' && (
                <p className="text-xs text-destructive">
                  Rejected by insurer: {existingDoc.rejection_reason}
                </p>
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                const path = application.signed_proposal_path;
                if (!path) return;
                const { data } = await supabase.storage.from('insurance-documents').createSignedUrl(path, 300);
                if (data?.signedUrl) window.open(data.signedUrl, '_blank');
              }}
            >
              <Eye className="h-3.5 w-3.5 mr-1" />
              View
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  // If signature was invalidated by data changes, show a re-sign prompt
  if (signatureInvalidated && stage === 'idle') {
    return (
      <Card className="border-amber-300 bg-amber-50">
        <CardContent className="pt-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="flex-1 space-y-1">
              <p className="text-sm font-medium">Signature needs to be renewed</p>
              <p className="text-xs text-muted-foreground">
                The application was changed after it was signed. Please review the updated
                proposal and sign again.
              </p>
            </div>
          </div>
          <Button onClick={handleGenerate} className="w-full mt-3">
            <FileText className="h-4 w-4 mr-1.5" />
            Review & Re-sign Proposal
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <PenTool className="h-4 w-4" />
            Geminia Insurance Proposal
          </CardTitle>
          <CardDescription>
            Generate the insurer proposal form from your application data, review it,
            and sign electronically. The signed PDF is uploaded to the insurer automatically.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {stage === 'idle' && (
            <>
              <div className="rounded-lg border border-border p-3 space-y-2">
                <div className="flex items-start gap-2">
                  <FileText className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                  <div className="text-sm space-y-1">
                    <p className="font-medium">Auto-generated proposal</p>
                    <p className="text-xs text-muted-foreground">
                      All your application details are compiled into a professional PDF
                      matching the Geminia livestock insurance proposal form.
                      Review, sign, and submit without printing.
                    </p>
                  </div>
                </div>
              </div>
              <Button onClick={handleGenerate} className="w-full">
                <FileText className="h-4 w-4 mr-1.5" />
                Generate & Review Proposal
              </Button>
            </>
          )}

          {stage === 'generating' && (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin mr-2" />
              <span className="text-sm text-muted-foreground">Generating proposal PDF...</span>
            </div>
          )}

          {stage === 'reviewing' && previewUrl && (
            <div className="space-y-3">
              <div className="rounded-lg border border-border overflow-hidden">
                <iframe src={previewUrl} className="w-full" style={{ height: '400px' }} title="Proposal preview" />
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={handleClose}>
                  Cancel
                </Button>
                <Button size="sm" className="flex-1" onClick={handleProceedToSign}>
                  <PenTool className="h-3.5 w-3.5 mr-1.5" />
                  Proceed to Sign
                </Button>
              </div>
            </div>
          )}

          {stage === 'signing' && (
            <div className="space-y-4">
              <div>
                <Label className="text-xs">Your full name</Label>
                <Input
                  value={signedByName}
                  onChange={(e) => setSignedByName(e.target.value)}
                  placeholder="Enter your name as it appears on the proposal"
                  className="mt-1"
                />
              </div>

              <div>
                <Label className="text-xs mb-2 block">Electronic signature</Label>
                <SignaturePad onChange={setSignatureDataUrl} />
              </div>

              <div className="space-y-2 pt-2">
                <label className="flex items-start gap-2">
                  <Checkbox checked={confirmedAccuracy} onCheckedChange={(v) => setConfirmedAccuracy(!!v)} />
                  <span className="text-sm">
                    I confirm that the information in this proposal is accurate and complete to the best of my knowledge.
                  </span>
                </label>
                <label className="flex items-start gap-2">
                  <Checkbox checked={authorisedSharing} onCheckedChange={(v) => setAuthorisedSharing(!!v)} />
                  <span className="text-sm">
                    I authorise DairiQ to share this proposal and supporting information with Geminia Insurance Company.
                  </span>
                </label>
              </div>

              <div className="flex gap-2 pt-1">
                <Button variant="outline" size="sm" onClick={() => setStage('reviewing')}>
                  Back
                </Button>
                <Button
                  size="sm"
                  className="flex-1"
                  onClick={handleSign}
                  disabled={!signatureDataUrl || !signedByName.trim() || !confirmedAccuracy || !authorisedSharing}
                >
                  <Upload className="h-3.5 w-3.5 mr-1.5" />
                  Sign & Upload to Insurer
                </Button>
              </div>
            </div>
          )}

          {stage === 'uploading' && (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin mr-2" />
              <span className="text-sm text-muted-foreground">Signing and uploading to insurer...</span>
            </div>
          )}

          {stage === 'done' && (
            <div className="flex items-start gap-3 py-2">
              <CheckCircle2 className="h-5 w-5 text-success shrink-0" />
              <div className="space-y-1">
                <p className="text-sm font-medium">Proposal signed and uploaded</p>
                <p className="text-xs text-muted-foreground">
                  Your signed proposal has been sent to the insurer for confirmation.
                </p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
}
