'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileText, Loader2, PenTool, CheckCircle2, AlertCircle, Upload, Eye,
  Keyboard, Pen, Maximize2, X, Download, Printer,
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
import { TypedSignature, type TypedSignatureData } from './typed-signature';
import { cn } from '@/lib/utils';

type Stage = 'idle' | 'generating' | 'reviewing' | 'signing' | 'uploading' | 'done';
type SignMethod = 'typed_name' | 'handwritten';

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
  const [signMethod, setSignMethod] = useState<SignMethod>('typed_name');
  const [handwrittenDataUrl, setHandwrittenDataUrl] = useState<string | null>(null);
  const [typedSignature, setTypedSignature] = useState<TypedSignatureData | null>(null);
  const [signedByName, setSignedByName] = useState('');
  const [confirmedAccuracy, setConfirmedAccuracy] = useState(false);
  const [authorisedSharing, setAuthorisedSharing] = useState(false);
  const [intentConfirmed, setIntentConfirmed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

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

  // Determine if we have a valid signature based on the selected method
  const hasValidSignature = signMethod === 'typed_name'
    ? (!!typedSignature && !!signedByName.trim())
    : (!!handwrittenDataUrl && !!signedByName.trim());

  const handleGenerate = async () => {
    setStage('generating');
    try {
      if (animals.length === 0) await loadAnimals();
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
    if (!signedByName.trim()) {
      toast.error('Please enter your name');
      return;
    }
    if (!confirmedAccuracy || !authorisedSharing || !intentConfirmed) {
      toast.error('Please confirm all declarations to proceed');
      return;
    }

    const signatureDataUrl = signMethod === 'typed_name'
      ? typedSignature?.dataUrl
      : handwrittenDataUrl;

    if (!signatureDataUrl) {
      toast.error(signMethod === 'typed_name'
        ? 'Please enter your name to generate the signature'
        : 'Please draw your signature');
      return;
    }

    setStage('uploading');
    try {
      const signedAt = new Date().toLocaleString('en-GB', {
        year: 'numeric', month: 'long', day: 'numeric',
        hour: '2-digit', minute: '2-digit',
      });

      const signedBlob = generateSignedProposalPdf(
        { application, animals, farmName },
        {
          signatureDataUrl,
          signedByName: signedByName.trim(),
          signedAt,
          applicationReference: application.application_reference,
          signatureMethod: signMethod,
          signatureFontId: typedSignature?.fontId,
        },
      );

      if (signedBlob.size > 1024 * 1024) {
        toast.error('The signed proposal exceeds the 1 MB limit. Please contact support.');
        setStage('signing');
        return;
      }

      // Store unsigned version
      const unsignedPath = `${user?.id}/${application.id}/proposal-unsigned-${Date.now()}.pdf`;
      const unsignedFile = await blobToFile(unsignedBlob!, `proposal-unsigned-${application.application_reference}.pdf`);
      const { error: unsignedErr } = await supabase
        .storage
        .from('insurance-documents')
        .upload(unsignedPath, unsignedFile, { contentType: 'application/pdf' });
      if (unsignedErr) throw new Error(`Failed to store unsigned proposal: ${unsignedErr.message}`);

      // Store signed version
      const signedPath = `${user?.id}/${application.id}/proposal-signed-${Date.now()}.pdf`;
      const signedFile = await blobToFile(signedBlob, `proposal-signed-${application.application_reference}.pdf`);
      const { error: signedErr } = await supabase
        .storage
        .from('insurance-documents')
        .upload(signedPath, signedFile, { contentType: 'application/pdf' });
      if (signedErr) throw new Error(`Failed to store signed proposal: ${signedErr.message}`);

      // Update application with signing audit trail (including method)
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
          signature_method: signMethod,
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

  const handleDownload = () => {
    if (!unsignedBlob) return;
    const url = URL.createObjectURL(unsignedBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `proposal-${application.application_reference}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePrint = () => {
    if (!unsignedBlob) return;
    const url = URL.createObjectURL(unsignedBlob);
    const printFrame = document.createElement('iframe');
    printFrame.style.position = 'fixed';
    printFrame.style.right = '0';
    printFrame.style.bottom = '0';
    printFrame.style.width = '0';
    printFrame.style.height = '0';
    printFrame.style.border = '0';
    printFrame.src = url;
    document.body.appendChild(printFrame);
    printFrame.onload = () => {
      try {
        printFrame.contentWindow?.focus();
        printFrame.contentWindow?.print();
      } catch {
        window.open(url, '_blank');
      }
      setTimeout(() => {
        document.body.removeChild(printFrame);
        URL.revokeObjectURL(url);
      }, 2000);
    };
  };

  const handleClose = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setUnsignedBlob(null);
    setHandwrittenDataUrl(null);
    setTypedSignature(null);
    setStage('idle');
  };

  // If already signed and confirmed (and not invalidated), show a completion card
  if (isAlreadySigned && stage === 'idle' && !signatureInvalidated) {
    const methodLabel = application.signature_method === 'typed_name'
      ? 'Typed name signature'
      : application.signature_method === 'handwritten'
        ? 'Handwritten signature'
        : 'Electronic signature';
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
              <p className="text-xs text-muted-foreground">{methodLabel}</p>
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
              <div className="relative rounded-lg border border-border overflow-hidden">
                <iframe src={previewUrl} className="w-full" style={{ height: '60vh', minHeight: '300px' }} title="Proposal preview" />
                <button
                  type="button"
                  onClick={() => setIsFullscreen(true)}
                  className="absolute top-2 right-2 rounded-md bg-black/60 text-white p-1.5 hover:bg-black/80 transition-colors"
                  title="View fullscreen"
                >
                  <Maximize2 className="h-4 w-4" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={handleClose}>
                  Cancel
                </Button>
                <Button variant="outline" size="sm" onClick={handleDownload}>
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                  Download
                </Button>
                <Button variant="outline" size="sm" onClick={handlePrint}>
                  <Printer className="h-3.5 w-3.5 mr-1.5" />
                  Print
                </Button>
                <Button size="sm" className="flex-1 min-w-[140px]" onClick={handleProceedToSign}>
                  <PenTool className="h-3.5 w-3.5 mr-1.5" />
                  Proceed to Sign
                </Button>
              </div>
            </div>
          )}

          {stage === 'signing' && (
            <div className="space-y-4">
              {/* Full name input — always required */}
              <div>
                <Label className="text-xs">Your full legal name</Label>
                <Input
                  value={signedByName}
                  onChange={(e) => setSignedByName(e.target.value)}
                  placeholder="Enter your name as it appears on the proposal"
                  className="mt-1"
                />
              </div>

              {/* Signing method selector */}
              <div>
                <Label className="text-xs mb-2 block">Signing method</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSignMethod('typed_name')}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border p-3 text-left transition-colors',
                      signMethod === 'typed_name'
                        ? 'border-primary bg-primary/5'
                        : 'border-border hover:bg-muted/50',
                    )}
                  >
                    <Keyboard className="h-4 w-4 shrink-0" />
                    <div>
                      <p className="text-sm font-medium">Type my name</p>
                      <p className="text-xs text-muted-foreground">Recommended on mobile</p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSignMethod('handwritten')}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border p-3 text-left transition-colors',
                      signMethod === 'handwritten'
                        ? 'border-primary bg-primary/5'
                        : 'border-border hover:bg-muted/50',
                    )}
                  >
                    <Pen className="h-4 w-4 shrink-0" />
                    <div>
                      <p className="text-sm font-medium">Draw signature</p>
                      <p className="text-xs text-muted-foreground">Use finger or stylus</p>
                    </div>
                  </button>
                </div>
              </div>

              {/* Signature area — changes based on selected method */}
              <div>
                <Label className="text-xs mb-2 block">
                  {signMethod === 'typed_name' ? 'Signature preview' : 'Signature pad'}
                </Label>
                {signMethod === 'typed_name' ? (
                  <TypedSignature
                    name={signedByName}
                    onChange={setTypedSignature}
                  />
                ) : (
                  <SignaturePad onChange={setHandwrittenDataUrl} />
                )}
              </div>

              {/* Consent declarations */}
              <div className="space-y-2 pt-2">
                <label className="flex items-start gap-2">
                  <Checkbox checked={intentConfirmed} onCheckedChange={(v) => setIntentConfirmed(!!v)} />
                  <span className="text-sm font-medium">
                    I intend this {signMethod === 'typed_name' ? 'typed name' : 'handwritten signature'} to be my
                    electronic signature. I confirm that I have reviewed this insurance proposal and agree to sign it.
                  </span>
                </label>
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
                  disabled={!hasValidSignature || !confirmedAccuracy || !authorisedSharing || !intentConfirmed}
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

      {/* Fullscreen proposal preview overlay */}
      {isFullscreen && previewUrl && (
        <div
          className="fixed inset-0 z-[100] bg-black/90 flex flex-col"
          onClick={() => setIsFullscreen(false)}
        >
          <div
            className="flex items-center justify-between px-4 py-3 bg-black/80 text-white shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-sm font-medium truncate">
              Insurance Proposal — {application.application_reference}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownload}
                className="rounded-md p-1.5 hover:bg-white/20 transition-colors"
                title="Download"
              >
                <Download className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="rounded-md p-1.5 hover:bg-white/20 transition-colors"
                title="Print"
              >
                <Printer className="h-5 w-5" />
              </button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setIsFullscreen(false);
                  handleProceedToSign();
                }}
              >
                <PenTool className="h-3.5 w-3.5 mr-1.5" />
                Proceed to Sign
              </Button>
              <button
                type="button"
                onClick={() => setIsFullscreen(false)}
                className="rounded-md p-1.5 hover:bg-white/20 transition-colors"
                title="Close fullscreen"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div
            className="flex-1 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <iframe
              src={previewUrl}
              className="w-full h-full border-0"
              title="Proposal fullscreen preview"
            />
          </div>
        </div>
      )}
    </>
  );
}
