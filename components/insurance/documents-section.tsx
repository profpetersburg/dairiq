'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  FileText, Upload, Loader2, CheckCircle2, AlertCircle, Trash2,
  FileCheck2, FileWarning, RefreshCw, Eye,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  uploadDocument, retryDocumentUpload, fetchDocuments, deleteDocument, getDocumentUploadUrl,
  REQUIRED_DOCUMENT_TYPES, DOCUMENT_LABELS,
  type InsuranceDocument, type InsuranceApplication,
} from '@/lib/insurance';
import { validatePdfBytes, isPdfExtension, checkFileSize, MAX_PAGES, MAX_FILE_SIZE } from '@/lib/pdf-validation';
import { ProposalSigner } from './proposal-signer';

const MANUAL_UPLOAD_TYPES = REQUIRED_DOCUMENT_TYPES.filter((t) => t !== 'signed_proposal');

type UploadState = {
  [key: string]: 'idle' | 'uploading' | 'done' | 'error';
};

export function DocumentsSection({ applicationId, application, farmName, onAllConfirmed, onApplicationUpdated }: {
  applicationId: string;
  application: InsuranceApplication;
  farmName: string;
  onAllConfirmed: (allConfirmed: boolean) => void;
  onApplicationUpdated: () => void;
}) {
  const { t } = usePreferences();
  const { user } = useAuth();
  const [documents, setDocuments] = useState<InsuranceDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadStates, setUploadStates] = useState<UploadState>({});
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewName, setPreviewName] = useState<string>('');
  const [previewDocType, setPreviewDocType] = useState<string>('');

  const loadDocuments = useCallback(async () => {
    const docs = await fetchDocuments(applicationId);
    setDocuments(docs);
    const confirmedCount = REQUIRED_DOCUMENT_TYPES.filter((type) =>
      docs.some((d) => d.document_type === type && d.upload_status === 'confirmed'),
    ).length;
    onAllConfirmed(confirmedCount === REQUIRED_DOCUMENT_TYPES.length);
    setLoading(false);
  }, [applicationId, onAllConfirmed]);

  useEffect(() => { loadDocuments(); }, [loadDocuments]);

  const getDocForType = (type: string): InsuranceDocument | undefined => {
    return documents.find((d) => d.document_type === type);
  };

  const handleFileSelect = async (documentType: string, file: File) => {
    // Quick extension/size pre-checks for instant feedback
    if (!isPdfExtension(file.name)) {
      toast.error('Only PDF files are accepted.');
      return;
    }
    const sizeErr = checkFileSize(file);
    if (sizeErr) {
      toast.error(sizeErr);
      return;
    }

    setUploadStates((prev) => ({ ...prev, [documentType]: 'uploading' }));

    try {
      // Full byte-level PDF validation: magic bytes, encryption, page count, corruption
      const validation = await validatePdfBytes(file);
      if (!validation.valid) {
        const firstError = validation.errors[0] || 'The PDF did not pass validation.';
        toast.error(firstError);
        setUploadStates((prev) => ({ ...prev, [documentType]: 'error' }));
        return;
      }

      if (!user) throw new Error('You must be signed in to upload documents.');
      const filePath = `${user.id}/${applicationId}/${documentType}-${Date.now()}.pdf`;
      const { error: uploadErr } = await supabase
        .storage
        .from('insurance-documents')
        .upload(filePath, file, { contentType: 'application/pdf', upsert: true });
      if (uploadErr) throw new Error(uploadErr.message);

      const existing = getDocForType(documentType);
      if (existing) {
        await deleteDocument(existing.id);
      }

      await uploadDocument(applicationId, filePath, file.name, file.size, documentType);

      setUploadStates((prev) => ({ ...prev, [documentType]: 'done' }));
      toast.success(`${DOCUMENT_LABELS[documentType]} uploaded successfully`);
      await loadDocuments();
    } catch (err) {
      setUploadStates((prev) => ({ ...prev, [documentType]: 'error' }));
      toast.error(`Upload failed: ${(err as Error).message}`);
    }
  };

  const handleDelete = async (documentType: string) => {
    const doc = getDocForType(documentType);
    if (!doc) return;
    try {
      await deleteDocument(doc.id);
      await supabase.storage.from('insurance-documents').remove([doc.file_path]);
      toast.success('Document removed');
      await loadDocuments();
    } catch (err) {
      toast.error(`Failed to remove: ${(err as Error).message}`);
    }
  };

  const handleRetry = async (docType: string) => {
    const doc = getDocForType(docType);
    if (!doc) return;
    setUploadStates((prev) => ({ ...prev, [docType]: 'uploading' }));
    try {
      await retryDocumentUpload(applicationId, doc.id);
      setUploadStates((prev) => ({ ...prev, [docType]: 'done' }));
      toast.success(`${DOCUMENT_LABELS[docType]} uploaded successfully`);
      await loadDocuments();
    } catch (err) {
      setUploadStates((prev) => ({ ...prev, [docType]: 'error' }));
      toast.error(`Upload failed: ${(err as Error).message}`);
    }
  };

  const handlePreview = async (doc: InsuranceDocument) => {
    try {
      const url = await getDocumentUploadUrl(doc.file_path);
      setPreviewUrl(url);
      setPreviewName(doc.file_name);
      setPreviewDocType(doc.document_type);
    } catch (err) {
      toast.error(`Could not preview: ${(err as Error).message}`);
    }
  };

  const confirmedCount = REQUIRED_DOCUMENT_TYPES.filter((type) => {
    const doc = getDocForType(type);
    return doc?.upload_status === 'confirmed';
  }).length;

  if (loading) {
    return (
      <Card>
        <CardContent className="pt-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading documents...
          </div>
        </CardContent>
      </Card>
    );
  }

  const signedProposalDoc = getDocForType('signed_proposal');

  return (
    <>
      {/* Proposal signer — generates, downloads, prints; farmer signs by hand and uploads scanned copy */}
      <ProposalSigner
        application={application}
        farmName={farmName}
        existingDoc={signedProposalDoc}
        onSigned={async () => { await loadDocuments(); onApplicationUpdated(); }}
        onGenerated={onApplicationUpdated}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <FileCheck2 className="h-4 w-4" />
            Supporting Documents
          </CardTitle>
          <CardDescription>
            Upload all mandatory documents. PDF only, max 1 MiB, max {MAX_PAGES} pages each.
            On your phone, choose an existing PDF from Files or your cloud storage. You can also scan a paper document to PDF first, then select it here.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Progress indicator */}
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Progress:</span>
            <Badge variant={confirmedCount === REQUIRED_DOCUMENT_TYPES.length ? 'default' : 'secondary'}>
              {confirmedCount} / {REQUIRED_DOCUMENT_TYPES.length} confirmed by insurer
            </Badge>
          </div>

          {/* Manual upload documents (exclude signed_proposal which is handled by ProposalSigner) */}
          {MANUAL_UPLOAD_TYPES.map((docType) => {
            const doc = getDocForType(docType);
            const status = doc?.upload_status || 'pending';
            const isUploading = uploadStates[docType] === 'uploading';

            return (
              <DocumentRow
                key={docType}
                docType={docType}
                label={DOCUMENT_LABELS[docType]}
                doc={doc}
                status={status}
                isUploading={isUploading}
                onFileSelect={(file) => handleFileSelect(docType, file)}
                onRetry={() => handleRetry(docType)}
                onDelete={() => handleDelete(docType)}
                onPreview={() => doc && handlePreview(doc)}
              />
            );
          })}
        </CardContent>
      </Card>

      {/* Preview modal */}
      {previewUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <div
            className="bg-background rounded-lg max-w-3xl w-full max-h-[90vh] overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-3 border-b">
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{previewName}</p>
                <p className="text-xs text-muted-foreground">{DOCUMENT_LABELS[previewDocType]}</p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setPreviewUrl(null)}>
                Close
              </Button>
            </div>
            <iframe src={previewUrl} className="w-full flex-1" style={{ minHeight: '60vh' }} title="Document preview" />
          </div>
        </div>
      )}
    </>
  );
}

function DocumentRow({
  docType, label, doc, status, isUploading, onFileSelect, onRetry, onDelete, onPreview,
}: {
  docType: string;
  label: string;
  doc: InsuranceDocument | undefined;
  status: string;
  isUploading: boolean;
  onFileSelect: (file: File) => void;
  onRetry: () => void;
  onDelete: () => void;
  onPreview: () => void;
}) {
  const inputId = `doc-input-${docType}`;

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onFileSelect(file);
    e.target.value = '';
  };

  const statusIcon = () => {
    if (isUploading) return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
    if (status === 'confirmed') return <CheckCircle2 className="h-4 w-4 text-success" />;
    if (status === 'rejected') return <FileWarning className="h-4 w-4 text-destructive" />;
    if (status === 'uploading') return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
    if (status === 'pending') return <FileText className="h-4 w-4 text-muted-foreground" />;
    return <Upload className="h-4 w-4 text-muted-foreground" />;
  };

  const statusLabel = () => {
    if (isUploading) return 'Uploading...';
    if (status === 'confirmed') return 'Confirmed by insurer';
    if (status === 'rejected') return 'Rejected by insurer';
    if (status === 'uploading') return 'Sending to insurer...';
    if (status === 'pending') return 'Awaiting insurer confirmation';
    return 'Not uploaded yet';
  };

  return (
    <div className={cn(
      'rounded-lg border p-3 transition-colors',
      status === 'confirmed' ? 'border-success/30 bg-success/5' :
      status === 'rejected' ? 'border-destructive/30 bg-destructive/5' :
      status === 'uploading' ? 'border-primary/30 bg-primary/5' :
      'border-border',
    )}>
      <div className="flex items-start gap-3">
        <div className="shrink-0 mt-0.5">{statusIcon()}</div>
        <div className="flex-1 min-w-0 space-y-1">
          <p className="text-sm font-medium">{label}</p>
          <p className="text-xs text-muted-foreground">{statusLabel()}</p>
          {!doc && !isUploading && (
            <p className="text-xs text-muted-foreground">PDF only, max 1 MiB, max {MAX_PAGES} pages</p>
          )}
          {doc?.rejection_reason && (
            <p className="text-xs text-destructive flex items-start gap-1">
              <AlertCircle className="h-3 w-3 shrink-0 mt-0.5" />
              {doc.rejection_reason}
            </p>
          )}
          {doc && (status === 'confirmed' || status === 'pending') && (
            <p className="text-xs text-muted-foreground truncate">
              {doc.file_name} · {(doc.file_size ? (doc.file_size / 1024).toFixed(0) : '?')} KB
            </p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {doc && status === 'confirmed' && (
            <>
              <Button variant="ghost" size="sm" onClick={onPreview} className="h-7 px-2">
                <Eye className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="sm" onClick={onDelete} className="h-7 px-2 text-destructive hover:text-destructive">
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
          {doc && status === 'pending' && !isUploading && (
            <Button
              variant="outline"
              size="sm"
              onClick={onRetry}
              disabled={isUploading}
              className="h-7"
            >
              <RefreshCw className="h-3.5 w-3.5 mr-1" />
              Retry
            </Button>
          )}
          {(status === 'rejected' || !doc) && !isUploading && (
            <label htmlFor={inputId}>
              <Button variant="outline" size="sm" asChild disabled={isUploading} className="h-7 cursor-pointer">
                <span>
                  {status === 'rejected' ? <RefreshCw className="h-3.5 w-3.5 mr-1" /> : <Upload className="h-3.5 w-3.5 mr-1" />}
                  {status === 'rejected' ? 'Replace' : doc ? 'Replace' : 'Upload'}
                </span>
              </Button>
            </label>
          )}
          <input
            id={inputId}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={handleInputChange}
          />
        </div>
      </div>
    </div>
  );
}
