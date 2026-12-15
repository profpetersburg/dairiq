'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  FileText, Loader2, PenTool, CheckCircle2, AlertCircle, Upload, Eye,
  Maximize2, X, Download, Printer, FileCheck2, Info,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import {
  uploadDocument, deleteDocument, fetchApplicationAnimals,
  type InsuranceApplication, type InsuranceAnimal, type InsuranceDocument,
} from '@/lib/insurance';
import {
  generateProposalPdf, blobToFile, validateProposal,
} from '@/lib/proposal-pdf';
import { validatePdfBytes, isPdfExtension, checkFileSize, MAX_PAGES } from '@/lib/pdf-validation';
import { cn } from '@/lib/utils';

type Stage = 'idle' | 'generating' | 'reviewing' | 'uploading' | 'done';

async function createProposalFingerprint(
  application: InsuranceApplication,
  animals: InsuranceAnimal[],
  farmName: string,
): Promise<string> {
  // Hash only fields that are rendered into the proposal. Workflow timestamps,
  // status changes, Modela responses and document uploads must not invalidate it.
  const snapshot = {
    application_reference: application.application_reference,
    farm_name: farmName,
    proposer: application.proposer || {},
    farm_details: application.farm_details || {},
    veterinary: application.veterinary || {},
    risk_history: application.risk_history || {},
    cover: application.cover || {},
    declarations: application.declarations || {},
    animals: animals.map((animal) => ({
      reference: animal.reference,
      tag: animal.tag,
      breed: animal.breed,
      age_months: animal.age_months,
      declared_value: animal.declared_value,
    })),
  };
  const canonical = JSON.stringify(snapshot, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
      : value,
  );
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function ProposalSigner({
  application,
  farmName,
  existingDoc,
  onSigned,
  onGenerated,
}: {
  application: InsuranceApplication;
  farmName: string;
  existingDoc?: InsuranceDocument | undefined;
  onSigned: () => void;
  onGenerated: () => void;
}) {
  const { user } = useAuth();
  const [stage, setStage] = useState<Stage>('idle');
  const [animals, setAnimals] = useState<InsuranceAnimal[]>([]);
  const [currentProposalFingerprint, setCurrentProposalFingerprint] = useState<string | null>(null);
  const [fingerprintReady, setFingerprintReady] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [unsignedBlob, setUnsignedBlob] = useState<Blob | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [uploadingScanned, setUploadingScanned] = useState(false);
  const [signedProposalUrl, setSignedProposalUrl] = useState<string | null>(null);
  const [loadingSignedProposal, setLoadingSignedProposal] = useState(false);

  const isAlreadyUploaded = existingDoc?.upload_status === 'confirmed' || existingDoc?.upload_status === 'pending' || existingDoc?.upload_status === 'uploading';

  const loadAnimals = useCallback(async () => {
    const a = await fetchApplicationAnimals(application.id);
    setAnimals(a);
  }, [application.id]);

  // Compare the current proposal content with the exact content snapshot that
  // was signed. updated_at is intentionally not used: Modela status syncs,
  // document uploads and polling all update it without changing proposal data.
  const signatureInvalidated = Boolean(
    application.proposal_signed &&
    (
      application.signature_application_reference !== application.application_reference ||
      (application.proposal_signature_fingerprint &&
        fingerprintReady &&
        currentProposalFingerprint &&
        application.proposal_signature_fingerprint !== currentProposalFingerprint)
    )
  );

  useEffect(() => {
    let cancelled = false;
    setFingerprintReady(false);
    (async () => {
      try {
        const currentAnimals = await fetchApplicationAnimals(application.id);
        if (cancelled) return;
        setAnimals(currentAnimals);
        const fingerprint = await createProposalFingerprint(application, currentAnimals, farmName);
        if (cancelled) return;
        setCurrentProposalFingerprint(fingerprint);
        setFingerprintReady(true);
      } catch (error) {
        console.error('Could not validate signed proposal content:', error);
        if (!cancelled) setFingerprintReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, [application, farmName]);

  const handleGenerate = async () => {
    setStage('generating');
    try {
      if (animals.length === 0) await loadAnimals();
      const issues = validateProposal({ application, animals, farmName });
      if (issues.length > 0) {
        toast.warning(`Proposal has ${issues.length} incomplete mandatory field(s). The PDF will be generated but cannot be submitted until these are resolved.`);
      }
      const blob = generateProposalPdf({ application, animals, farmName });
      if (!user) throw new Error('You must be signed in to save the generated proposal.');
      const unsignedPath = `${user.id}/${application.id}/proposal-unsigned-${Date.now()}.pdf`;
      const unsignedFile = await blobToFile(blob, `proposal-unsigned-${application.application_reference}.pdf`);
      const { error: storeErr } = await supabase.storage.from('insurance-documents')
        .upload(unsignedPath, unsignedFile, { contentType: 'application/pdf', upsert: false });
      if (storeErr) throw new Error(`Could not save generated proposal: ${storeErr.message}`);
      const { error: pathErr } = await supabase.from('insurance_applications')
        .update({ unsigned_proposal_path: unsignedPath }).eq('id', application.id);
      if (pathErr) throw new Error(`Could not record generated proposal: ${pathErr.message}`);
      onGenerated();
      setUnsignedBlob(blob);
      const url = URL.createObjectURL(blob);
      setPreviewUrl(url);
      setStage('reviewing');
    } catch (err) {
      toast.error(`Failed to generate proposal: ${(err as Error).message}`);
      setStage('idle');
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
    setStage('idle');
  };

  // Upload a scanned handwritten-signed proposal PDF
  const handleScannedUpload = async (file: File) => {
    if (!isPdfExtension(file.name)) {
      toast.error('Only PDF files are accepted.');
      return;
    }

    const sizeErr = checkFileSize(file);
    if (sizeErr) {
      toast.error(sizeErr);
      return;
    }

    setUploadingScanned(true);
    try {
      const validation = await validatePdfBytes(file);
      if (!validation.valid) {
        toast.error(validation.errors[0] || 'The PDF did not pass validation.');
        setUploadingScanned(false);
        return;
      }

      // Store the unsigned generated proposal for record-keeping
      let unsignedPath: string | null = null;
      if (unsignedBlob) {
        unsignedPath = `${user?.id}/${application.id}/proposal-unsigned-${Date.now()}.pdf`;
        const unsignedFile = await blobToFile(unsignedBlob, `proposal-unsigned-${application.application_reference}.pdf`);
        const { error: unsignedErr } = await supabase
          .storage
          .from('insurance-documents')
          .upload(unsignedPath, unsignedFile, { contentType: 'application/pdf' });
        if (unsignedErr) {
          console.warn('Failed to store unsigned proposal:', unsignedErr.message);
          unsignedPath = null;
        }
      }

      // Store the scanned signed proposal
      const signedPath = `${user?.id}/${application.id}/proposal-signed-${Date.now()}.pdf`;
      const signedFile = await blobToFile(file, `proposal-signed-${application.application_reference}.pdf`);
      const { error: signedErr } = await supabase
        .storage
        .from('insurance-documents')
        .upload(signedPath, signedFile, { contentType: 'application/pdf' });
      if (signedErr) throw new Error(`Failed to store signed proposal: ${signedErr.message}`);

      // Persist a content fingerprint alongside the signing audit trail.
      // This lets us detect real proposal edits without treating routine status
      // updates, event polling or document uploads as changes to signed content.
      const proposalAnimals = animals.length > 0 ? animals : await fetchApplicationAnimals(application.id);
      const proposalFingerprint = await createProposalFingerprint(application, proposalAnimals, farmName);
      const { error: updateErr } = await supabase
        .from('insurance_applications')
        .update({
          proposal_signed: true,
          signed_by_user_id: user?.id || null,
          signed_at: new Date().toISOString(),
          signature_application_reference: application.application_reference,
          proposal_signature_fingerprint: proposalFingerprint,
          unsigned_proposal_path: unsignedPath,
          signed_proposal_path: signedPath,
          signature_method: 'handwritten_scanned',
        })
        .eq('id', application.id);
      if (updateErr) throw new Error(`Failed to record signing: ${updateErr.message}`);

      // Replace existing signed_proposal document if any
      if (existingDoc) {
        await deleteDocument(existingDoc.id);
      }

      // Upload scanned signed PDF to Modela as signed_proposal document type
      await uploadDocument(application.id, signedPath, signedFile.name, signedFile.size, 'signed_proposal');

      setStage('done');
      toast.success('Signed proposal uploaded to insurer');
      onSigned();
    } catch (err) {
      toast.error(`Upload failed: ${(err as Error).message}`);
    } finally {
      setUploadingScanned(false);
    }
  };

  // If already uploaded and confirmed (and not invalidated), show a completion card
  if (isAlreadyUploaded && stage === 'idle' && fingerprintReady && !signatureInvalidated) {
    const statusLabel = existingDoc?.upload_status === 'confirmed'
      ? 'Confirmed by insurer'
      : existingDoc?.upload_status === 'uploading'
        ? 'Sending to insurer...'
        : existingDoc?.upload_status === 'rejected'
          ? 'Rejected by insurer'
          : 'Uploaded, awaiting insurer confirmation';

    return (
      <>
      <Card className="border-success/30 bg-success/5">
        <CardContent className="pt-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-success shrink-0 mt-0.5" />
            <div className="flex-1 space-y-1">
              <p className="text-sm font-medium">Signed proposal uploaded</p>
              <p className="text-xs text-muted-foreground">
                {application.signed_at ? `Uploaded on ${new Date(application.signed_at).toLocaleDateString()}` : ''}
              </p>
              <p className="text-xs text-muted-foreground">{statusLabel}</p>
              {existingDoc?.upload_status === 'rejected' && existingDoc.rejection_reason && (
                <p className="text-xs text-destructive">
                  Rejected: {existingDoc.rejection_reason}
                </p>
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={loadingSignedProposal || !application.signed_proposal_path}
              onClick={async () => {
                const path = application.signed_proposal_path;
                if (!path) {
                  toast.error('The signed proposal file could not be located.');
                  return;
                }
                setLoadingSignedProposal(true);
                try {
                  const { data, error } = await supabase.storage
                    .from('insurance-documents')
                    .createSignedUrl(path, 300);
                  if (error || !data?.signedUrl) {
                    throw new Error(error?.message || 'Could not create a secure viewing link.');
                  }
                  setSignedProposalUrl(data.signedUrl);
                } catch (error) {
                  toast.error(`Could not open signed proposal: ${(error as Error).message}`);
                } finally {
                  setLoadingSignedProposal(false);
                }
              }}
            >
              {loadingSignedProposal
                ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                : <Eye className="h-3.5 w-3.5 mr-1" />}
              {loadingSignedProposal ? 'Opening…' : 'View'}
            </Button>
          </div>
        </CardContent>
      </Card>
      {signedProposalUrl && (
        <div className="fixed inset-0 z-[120] flex flex-col bg-background" role="dialog" aria-modal="true" aria-label="Signed insurance proposal">
          <div className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b bg-background px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-4">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">Signed insurance proposal</p>
              <p className="text-xs text-muted-foreground">Secure document preview</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <a
                href={signedProposalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center justify-center rounded-md border px-3 text-sm font-medium"
              >
                <Download className="mr-1.5 h-4 w-4" />
                <span className="hidden xs:inline">Download</span>
              </a>
              <Button variant="outline" size="sm" onClick={() => setSignedProposalUrl(null)} aria-label="Close proposal viewer">
                <X className="h-4 w-4" />
                <span className="ml-1 hidden sm:inline">Close</span>
              </Button>
            </div>
          </div>
          <div className="min-h-0 flex-1 bg-muted">
            <iframe
              src={signedProposalUrl}
              title="Signed insurance proposal PDF"
              className="h-full w-full border-0"
              style={{ height: 'calc(100dvh - 3.5rem)' }}
              allow="fullscreen"
            />
          </div>
        </div>
      )}
      </>
    );
  }

  // If signature was invalidated by data changes, show a re-upload prompt
  if (signatureInvalidated && stage === 'idle') {
    return (
      <Card className="border-amber-300 bg-amber-50">
        <CardContent className="pt-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="flex-1 space-y-1">
              <p className="text-sm font-medium">Signed proposal needs to be renewed</p>
              <p className="text-xs text-muted-foreground">
                The application was changed after the proposal was signed. Please download
                the updated proposal, sign it by hand, and re-upload the scanned copy.
              </p>
            </div>
          </div>
          <Button onClick={handleGenerate} className="w-full mt-3">
            <FileText className="h-4 w-4 mr-1.5" />
            Generate Updated Proposal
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
            Generate the insurer proposal form, print and sign it by hand,
            then scan and upload the signed copy. Digitally signed PDFs are
            not accepted by the insurer.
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
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2 pt-1">
                  <Info className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
                  <div className="text-xs text-muted-foreground space-y-1">
                    <p className="font-medium text-foreground">How to complete your proposal:</p>
                    <p>1. Generate and download the proposal PDF below.</p>
                    <p>2. Print the proposal and sign it by hand.</p>
                    <p>3. Scan the signed document and save it as a PDF.</p>
                    <p>4. Upload the scanned signed PDF using the upload button. On your phone, choose the PDF from Files or cloud storage; you can also scan directly to PDF first.</p>
                    <p>PDF only, max 1 MiB, max {MAX_PAGES} pages.</p>
                  </div>
                </div>
              </div>
              <Button onClick={handleGenerate} className="w-full">
                <FileText className="h-4 w-4 mr-1.5" />
                Generate Proposal
              </Button>

              {/* Upload scanned signed proposal directly (if proposal was already generated/downloaded) */}
              <div className="pt-2 border-t">
                <p className="text-xs text-muted-foreground mb-2">
                  Already printed and signed? Upload your scanned signed proposal:
                </p>
                <ScannedUploadButton
                  onFile={handleScannedUpload}
                  disabled={uploadingScanned}
                  isUploading={uploadingScanned}
                />
              </div>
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
                  Close
                </Button>
                <Button variant="outline" size="sm" onClick={handleDownload}>
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                  Download
                </Button>
                <Button variant="outline" size="sm" onClick={handlePrint}>
                  <Printer className="h-3.5 w-3.5 mr-1.5" />
                  Print
                </Button>
              </div>

              {/* Upload scanned signed proposal */}
              <div className="pt-3 border-t space-y-2">
                <div className="flex items-start gap-2">
                  <Info className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
                  <div className="text-xs text-muted-foreground">
                    <p className="font-medium text-foreground">Next steps:</p>
                    <p>Print this proposal, sign it by hand, then scan the signed copy
                    and upload it below. The scanned PDF will be submitted to the insurer.</p>
                  </div>
                </div>
                <ScannedUploadButton
                  onFile={handleScannedUpload}
                  disabled={uploadingScanned}
                  isUploading={uploadingScanned}
                />
              </div>
            </div>
          )}

          {stage === 'uploading' && (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin mr-2" />
              <span className="text-sm text-muted-foreground">Uploading signed proposal to insurer...</span>
            </div>
          )}

          {stage === 'done' && (
            <div className="space-y-3">
              <div className="flex items-start gap-3 py-2">
                <CheckCircle2 className="h-5 w-5 text-success shrink-0" />
                <div className="space-y-1">
                  <p className="text-sm font-medium">Signed proposal uploaded</p>
                  <p className="text-xs text-muted-foreground">
                    Your scanned signed proposal has been sent to the insurer for confirmation.
                  </p>
                </div>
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

function ScannedUploadButton({
  onFile,
  disabled,
  isUploading,
}: {
  onFile: (file: File) => void;
  disabled: boolean;
  isUploading: boolean;
}) {
  const inputId = 'scanned-proposal-upload';
  return (
    <>
      <input
        id={inputId}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = '';
        }}
      />
      <label htmlFor={inputId}>
        <Button variant="default" size="sm" asChild disabled={disabled} className="w-full cursor-pointer">
          <span>
            {isUploading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                Uploading...
              </>
            ) : (
              <>
                <Upload className="h-3.5 w-3.5 mr-1.5" />
                Upload Scanned Signed Proposal
              </>
            )}
          </span>
        </Button>
      </label>
    </>
  );
}
