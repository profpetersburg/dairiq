'use client';
import { useRef, useState } from 'react';
import { Camera, ChevronDown, FileText, Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { usePreferences } from '@/lib/preferences-context';
import { supabase } from '@/lib/supabase';
import { driverKycDocumentUrl, type DeliveryDriver, type DriverKycDocument } from '@/lib/marketplace';
import { acceptedTypes, DOCUMENT_TYPES, documentExtension, isPhoto, isRequired, latestDocuments, submittedAfterReview, validateDocument, type DocumentType } from './document-rules';

type Props = {
  driver: DeliveryDriver;
  documents: DriverKycDocument[] | null;
  online: boolean;
  onUploaded: (document: DriverKycDocument) => void;
  onRefresh: () => void;
};

export function DriverDocuments({driver,documents,online,onUploaded,onRefresh}:Props) {
  const {t,language}=usePreferences();
  const [selected,setSelected]=useState<{type:DocumentType;file:File}|null>(null);
  const [editing,setEditing]=useState<DocumentType|null>(null);
  const [uploading,setUploading]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [view,setView]=useState<{id:string;url:string}|null>(null);
  const [viewBusy,setViewBusy]=useState<string|null>(null);
  const lock=useRef(false);
  const fileRef=useRef<HTMLInputElement>(null);
  const cameraRef=useRef<HTMLInputElement>(null);
  const groups=latestDocuments(documents??[]);
  const date=(value:string)=>new Date(value).toLocaleDateString(language==='sw'?'sw-KE':'en-KE',{day:'numeric',month:'short',year:'numeric'});
  const tr=(key:string)=>t('mp.drv.docs.'+key);
  const choose=(type:DocumentType,file:File|null)=>{setError(null);if(!file)return;const invalid=validateDocument(type,file);if(invalid){setError(tr(invalid));setSelected(null);return}setSelected({type,file})};
  const upload=async()=>{
    if(!selected||!online||lock.current)return;
    const {type,file}=selected;
    const invalid=validateDocument(type,file);if(invalid){setError(tr(invalid));return}
    lock.current=true;setUploading(true);setError(null);
    let path:string|null=null;
    try{
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(authError||!user||user.id!==driver.user_id)throw new Error('session');
      const extension=documentExtension(file.type);if(!extension)throw new Error('type');
      path=user.id+'/'+type+'-'+crypto.randomUUID()+'.'+extension;
      const {error:uploadError}=await supabase.storage.from('driver-kyc').upload(path,file,{contentType:file.type,upsert:false});
      if(uploadError)throw uploadError;
      const {data,error:insertError}=await supabase.from('driver_kyc_documents').insert({
        driver_id:driver.id,uploaded_by:user.id,document_type:type,storage_path:path,
      }).select('id,driver_id,document_type,storage_path,created_at').single();
      let saved=data as DriverKycDocument|null;
      if(insertError){
        // In an ambiguous network failure, check whether the metadata committed.
        const check=await supabase.from('driver_kyc_documents').select('id,driver_id,document_type,storage_path,created_at').eq('storage_path',path).maybeSingle();
        if(check.data)saved=check.data as DriverKycDocument;
        else {
          // Clean up only on an explicit rejected insert, never remove a potentially committed file.
          if(!check.error&&['42501','23503','23505','23514','22P02'].includes(insertError.code))await supabase.storage.from('driver-kyc').remove([path]);
          throw insertError;
        }
      }
      if(!saved)throw new Error('missing document');
      onUploaded(saved);setSelected(null);setEditing(null);toast.success(tr('uploadSuccess'));
    }catch(e){setError(e instanceof Error&&e.message==='session'?tr('signInAgain'):tr('uploadFailed'))}
    finally{lock.current=false;setUploading(false)}
  };
  const prepareView=async(doc:DriverKycDocument)=>{
    setViewBusy(doc.id);setView(null);setError(null);
    try{const url=await driverKycDocumentUrl(doc.storage_path);if(!url)throw new Error('view');setView({id:doc.id,url})}catch{setError(tr('viewFailed'))}finally{setViewBusy(null)}
  };
  const viewButton=(doc:DriverKycDocument)=><div className="flex flex-wrap gap-2">
    <Button variant="outline" className="min-h-11 rounded-full" disabled={!online||viewBusy!==null} onClick={()=>void prepareView(doc)}>{viewBusy===doc.id?<Loader2 className="h-4 w-4 animate-spin"/>:tr('view')}</Button>
    {view?.id===doc.id&&<Button asChild className="min-h-11 rounded-full"><a href={view.url} target="_blank" rel="noopener noreferrer" onClick={()=>setView(null)}>{tr('open')}</a></Button>}
  </div>;
  return <section id="driver-documents" className="scroll-mt-24 space-y-4 rounded-[1.25rem] border bg-card p-5 shadow-sm">
    <div><h2 className="font-display text-lg font-bold">{t('mp.drv.ui.documents')}</h2><p className="mt-1 text-sm text-muted-foreground">{tr('description')}</p></div>
    {documents===null?<div role="status" className="space-y-2"><p className="text-sm text-muted-foreground">{t('mp.drv.ui.unavailable')}</p><Button variant="outline" className="min-h-11 rounded-full" onClick={onRefresh} disabled={!online}>{t('mp.drv.ui.retry')}</Button></div>:<>
      {DOCUMENT_TYPES.map(type=>{
        const versions=groups.get(type)??[];const latest=versions[0];const pending=latest&&submittedAfterReview(latest.created_at,driver.verified_at);
        return <div key={type} className="space-y-3 border-t pt-4">
          <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-muted"><FileText className="h-5 w-5 text-primary"/></span><div className="min-w-0 flex-1"><h3 className="text-sm font-semibold">{t('mp.drv.ui.doc.'+type)}</h3><p className="mt-1 text-xs text-muted-foreground">{latest?t('mp.drv.docs.submittedOn',{date:date(latest.created_at)}):tr(isRequired(type,driver.vehicle_type)?'required':'optional')}</p></div>
          <Badge variant="outline" className="shrink-0 whitespace-normal text-xs">{pending?tr('newSubmission'):latest?t('mp.drv.ui.submitted'):tr('missing')}</Badge></div>
          <div className="flex flex-wrap gap-2">{latest&&viewButton(latest)}<Button className="min-h-11 flex-1 rounded-full" variant={latest?'outline':'default'} disabled={!online||uploading} onClick={()=>{setEditing(type);setSelected(null);setError(null)}}><Upload className="mr-1.5 h-4 w-4"/>{tr(latest?'update':'add')}</Button></div>
          {editing===type&&<div className="space-y-3 rounded-xl border bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">{tr(isPhoto(type)?'photoHint':'fileHint')}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="min-h-11 rounded-full" disabled={uploading} onClick={()=>fileRef.current?.click()}>{tr('choose')}</Button>
              <input ref={fileRef} type="file" accept={acceptedTypes(type).join(',')} className="sr-only" tabIndex={-1} onChange={e=>{choose(type,e.target.files?.[0]??null);e.target.value=''}}/>
              <Button variant="outline" className="min-h-11 rounded-full" disabled={uploading} onClick={()=>cameraRef.current?.click()}><Camera className="mr-1 h-4 w-4"/>{tr('camera')}</Button>
              <input ref={cameraRef} type="file" accept="image/jpeg,image/png,image/webp" capture={type==='driver-selfie'?'user':'environment'} className="sr-only" tabIndex={-1} onChange={e=>{choose(type,e.target.files?.[0]??null);e.target.value=''}}/>
            </div>
            {selected?.type===type&&<p className="break-all text-sm font-medium">{selected.file.name} · {(selected.file.size/1024/1024).toFixed(1)} MB</p>}
            {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex flex-wrap gap-2"><Button variant="outline" className="min-h-11 rounded-full" disabled={uploading} onClick={()=>{setEditing(null);setSelected(null);setError(null)}}>{t('common.cancel')}</Button><Button className="min-h-11 flex-1 rounded-full" disabled={!online||uploading||selected?.type!==type} onClick={()=>void upload()}>{uploading?<><Loader2 className="mr-2 h-4 w-4 animate-spin"/>{tr('uploading')}</>:tr('submit')}</Button></div>
          </div>}
          {versions.length>1&&<details className="rounded-xl border px-3"><summary className="flex min-h-11 cursor-pointer items-center justify-between text-sm text-muted-foreground">{tr('previousVersions')} ({versions.length-1})<ChevronDown className="h-4 w-4"/></summary>{versions.slice(1).map(doc=><div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2"><span className="text-xs text-muted-foreground">{date(doc.created_at)}</span>{viewButton(doc)}</div>)}</details>}
        </div>
      })}
      {error&&!editing&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground">{tr('reviewHint')}</p>
    </>}
  </section>;
}
