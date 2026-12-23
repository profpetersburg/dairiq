'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { buildStaffReferralLink, createStaffReferralQr, rasterizeStaffReferralQr, referralKinds, referralLabels, type ReferralKind, type ReferralQr } from '@/lib/staff-referral-qr';

function makePng(qr:ReferralQr):string {
  const {size,data}=rasterizeStaffReferralQr(qr);
  const canvas=document.createElement('canvas');
  canvas.width=size;canvas.height=size;
  const context=canvas.getContext('2d');
  if(!context)throw new Error('PNG export unavailable');
  const pixels=context.createImageData(size,size);
  pixels.data.set(data);
  context.putImageData(pixels,0,0);
  return canvas.toDataURL('image/png');
}

function savePng(dataUrl:string,filename:string) {
  const anchor=document.createElement('a');
  anchor.href=dataUrl;anchor.download=filename;
  document.body.appendChild(anchor);anchor.click();anchor.remove();
}

export function StaffReferralShare({referral,kind,disabled=false,compact=false}:{
  referral:string;kind?:ReferralKind;disabled?:boolean;compact?:boolean;
}) {
  const roleId=useId();
  const [origin,setOrigin]=useState('');
  const [selection,setSelection]=useState<ReferralKind>('any');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const role=kind??selection;
  useEffect(()=>{setOrigin(window.location.origin);},[]);
  useEffect(()=>{setNotice('');},[role,referral]);
  const link=useMemo(()=>buildStaffReferralLink(origin,referral,role),[origin,referral,role]);
  const qr=useMemo(()=>{
    try{return createStaffReferralQr(origin,referral,role);}catch{return null;}
  },[origin,referral,role]);
  const filename='dairiq-referral-'+role+'.png';
  const copy=async()=>{
    if(!link)return;
    try{await navigator.clipboard.writeText(link);setNotice('Referral link copied.');}
    catch{setNotice('Copy unavailable. Select and copy the link displayed below.');}
  };
  const download=()=>{
    if(!qr)return;
    try{savePng(makePng(qr),filename);setNotice('Your QR image is ready to save or share.');}
    catch{setNotice('Could not save the QR image. You can still copy the signup link.');}
  };
  const share=async()=>{
    if(!qr||busy)return;
    setBusy(true);setNotice('');
    try{
      const png=makePng(qr);
      const base64=png.split(',')[1];
      if(typeof File!=='undefined'&&typeof navigator.share==='function'&&typeof navigator.canShare==='function'&&base64){
        const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
        const file=new File([bytes],filename,{type:'image/png'});
        if(navigator.canShare({files:[file]})){
          await navigator.share({files:[file],title:'DairiQ signup QR',text:'Scan to register with DairiQ.'});
          return;
        }
      }
      // A desktop/browser without file sharing can save the same PNG for manual sharing.
      savePng(png,filename);setNotice('QR image is ready to save. Attach it manually to your message.');
    }catch(error){
      if(!(error instanceof Error&&error.name==='AbortError'))setNotice('Sharing unavailable. Use Download QR or Copy link instead.');
    }finally{setBusy(false);}
  };

  return <section aria-label="Public referral QR" className={'space-y-3 rounded-xl border '+(compact?'p-3':'p-4')}>
    <div className="space-y-1">
      <h2 className="font-semibold">{kind?'Registration referral QR':'Your referral QR & link'}</h2>
      <p className="text-xs text-muted-foreground">Share this public registration code. It is not your authenticator QR or invitation code.</p>
      {!compact&&<code className="block break-all rounded border p-2 text-sm">{referral}</code>}
    </div>
    {!kind&&<div className="space-y-1"><Label htmlFor={roleId}>Register as</Label>
      <select id={roleId} value={selection} onChange={event=>setSelection(event.target.value as ReferralKind)}
        className="min-h-11 w-full rounded-md border bg-background px-3 py-2 text-sm" disabled={disabled||busy}>
        {referralKinds.map(value=><option key={value} value={value}>{referralLabels[value]}</option>)}
      </select>
    </div>}
    {kind&&<p className="text-sm font-medium">{referralLabels[kind]}</p>}
    {!origin&&<p className="text-xs text-muted-foreground" role="status">Preparing referral link…</p>}
    {origin&&!link&&<p className="text-sm text-destructive" role="alert">Referral code is unavailable. Refresh your staff workspace.</p>}
    {qr&&<div className="flex flex-col items-center gap-2 rounded-lg bg-white p-3">
      <svg role="img" aria-label={'Scan to register as '+referralLabels[role]} viewBox={'0 0 '+qr.size+' '+qr.size}
        width={256} height={256} className="h-auto max-w-full" shapeRendering="crispEdges" xmlns="http://www.w3.org/2000/svg">
        <rect width={qr.size} height={qr.size} fill="#fff"/>
        <path d={qr.path} fill="#000"/>
      </svg>
      <p className="text-center text-xs text-slate-700">Scan with a phone camera to open DairiQ registration.</p>
    </div>}
    {link&&<>
      <p className="break-all select-all rounded-lg bg-muted p-2 text-xs" aria-label="Referral registration link">{link}</p>
      {!qr&&<p className="text-xs text-muted-foreground">QR unavailable. Copy the signup link instead.</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="button" variant="outline" disabled={disabled||busy} onClick={()=>void copy()}>Copy link</Button>
        {qr&&<><Button size="sm" type="button" variant="outline" disabled={disabled||busy} onClick={download}>Download QR</Button>
          <Button size="sm" type="button" disabled={disabled||busy} onClick={()=>void share()}>{busy?'Sharing…':'Share QR'}</Button></>}
      </div>
    </>}
    {notice&&<p role="status" className="break-words text-xs text-muted-foreground">{notice}</p>}
  </section>;
}
