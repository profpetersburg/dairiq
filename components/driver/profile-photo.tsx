'use client';
/* eslint-disable @next/next/no-img-element -- Private images must not be sent to an image optimiser. */
import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, Truck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import type { DriverKycDocument } from '@/lib/marketplace';
import { timeout } from './journey';

type PhotoKind = 'driver-selfie' | 'vehicle-photo';
type Props = {
  kind: PhotoKind;
  document: DriverKycDocument | null;
  online: boolean;
  documentsLoading: boolean;
  initials?: string;
};
type PhotoState = { key: string; status: 'loading' | 'ready' | 'failed'; url?: string };

// Storage remains private. Download with the current authenticated session and
// retain only a temporary browser object URL, never a short-lived signed link.
export function PrivateDriverPhoto({kind,document,online,documentsLoading,initials}:Props) {
  const {t}=usePreferences();
  const [photo,setPhoto]=useState<PhotoState|null>(null);
  const [attempt,setAttempt]=useState(0);
  const path=document?.document_type===kind?document.storage_path:null;
  const key=path?document!.id+':'+path:'';
  const label=t(kind==='driver-selfie'?'mp.drv.ui.selfie':'mp.drv.ui.vehiclePhoto');

  useEffect(()=>{
    if(!path||!online){setPhoto(null);return;}
    let active=true;
    let objectUrl:string|null=null;
    setPhoto({key,status:'loading'});
    void (async()=>{
      try{
        const {data,error}=await timeout(supabase.storage.from('driver-kyc').download(path));
        if(error||!data?.size||!data.type.startsWith('image/'))throw new Error('Invalid profile image');
        if(!active)return;
        objectUrl=URL.createObjectURL(data);
        setPhoto({key,status:'ready',url:objectUrl});
      }catch{
        if(active)setPhoto({key,status:'failed'});
      }
    })();
    return ()=>{
      active=false;
      if(objectUrl)URL.revokeObjectURL(objectUrl);
    };
  },[path,key,online,attempt]);

  const current=photo?.key===key&&online?photo:null;
  const failed=!!path&&(!online||current?.status==='failed');
  const loading=documentsLoading||!!path&&online&&(!current||current.status==='loading');
  const selfie=kind==='driver-selfie';
  const retry=()=>setAttempt(n=>n+1);
  const onImageError=()=>setPhoto(prev=>prev?.key===key&&prev?.url===current?.url?{key,status:'failed'}:prev);
  if(current?.status==='ready'&&current.url){
    return <img key={current.url} src={current.url} alt={label}
      onError={onImageError} decoding="async"
      className={selfie?'h-14 w-14 shrink-0 rounded-full object-cover':'max-h-44 w-full rounded-xl object-contain'}/>;
  }
  if(selfie){
    const avatar='grid h-14 w-14 shrink-0 place-items-center rounded-full bg-primary text-lg font-bold text-primary-foreground';
    if(failed)return <button type="button" className={avatar+' relative'} aria-label={t('mp.drv.ui.retryPhoto',{label})}
      title={t('mp.drv.ui.photoLoadFailed')} disabled={!online} onClick={retry}>
      {initials}<RefreshCw aria-hidden className="absolute -bottom-1 -right-1 h-5 w-5 rounded-full bg-card p-1 text-primary shadow-sm"/>
    </button>;
    return <span className={avatar} role={loading?'status':undefined} aria-label={loading?t('mp.drv.ui.photoLoading'):label}>
      {loading?<Loader2 className="h-5 w-5 animate-spin" aria-hidden/>:initials}
    </span>;
  }
  return <div className="flex min-h-20 items-center justify-center gap-3 rounded-xl border border-dashed bg-muted/30 p-3 text-sm text-muted-foreground" role="status">
    {loading?<Loader2 className="h-5 w-5 animate-spin" aria-hidden/>:<Truck className="h-5 w-5 shrink-0" aria-hidden/>}
    <div><p>{loading?t('mp.drv.ui.photoLoading'):failed?t('mp.drv.ui.photoLoadFailed'):t('mp.drv.ui.photoMissing')}</p>
      {failed&&<button type="button" className="min-h-11 text-primary underline" disabled={!online} onClick={retry}
        aria-label={t('mp.drv.ui.retryPhoto',{label})}>{t('mp.drv.ui.retry')}</button>}
    </div>
  </div>;
}
