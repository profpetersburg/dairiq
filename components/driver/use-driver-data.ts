'use client';
import { useCallback,useEffect,useRef,useState } from 'react';
import { supabase } from '@/lib/supabase';
import { fetchDriverQueue,fetchDeliverySettings,fetchDeliveryProof,fetchDriverKycDocuments,fetchDriverDeliveryHistory,fetchDriverAvailableBalance,fetchDriverEarningsSummary,type DeliveryDriver,type DriverQueueItem,type DeliverySettings,type DeliveryProof,type DriverKycDocument,type DeliveryHistoryItem,type DriverAvailableBalance,type DriverEarningsSummary,type AssignmentStatus,type DeliveryAssignment } from '@/lib/marketplace';
import { isActive,sessionExpired,timeout } from './journey';
import type { RequestPreferences,Invite } from './profile-panel';

function readCache(userId:string):DriverQueueItem[]{try{const data=JSON.parse(sessionStorage.getItem('dairiq-driver-job:'+userId)??'[]');return Array.isArray(data)?data.filter(isActive):[]}catch{return[]}}
function cache(userId:string,rows:DriverQueueItem[]){try{sessionStorage.setItem('dairiq-driver-job:'+userId,JSON.stringify(rows.filter(isActive).map(r=>({...r,supplier_phone:null,recipient_phone:null,delivery_instructions:null}))))}catch{}}
export function clearDriverCache(userId:string){try{sessionStorage.removeItem('dairiq-driver-job:'+userId)}catch{}}
export function useDriverData(userId:string,online:boolean,watchRating=false) {
 const [driver,setDriver]=useState<DeliveryDriver|null>(null);const [profileState,setProfileState]=useState<'loading'|'ready'|'failed'>('loading');
 const [queue,setQueue]=useState<DriverQueueItem[]|null>(null);const [settings,setSettings]=useState<DeliverySettings|null>(null);const [proofs,setProofs]=useState<Map<string,DeliveryProof>>(new Map());
 const [preferences,setPreferences]=useState<RequestPreferences|null>(null);const [invites,setInvites]=useState<Invite[]|null>(null);const [documents,setDocuments]=useState<DriverKycDocument[]|null>(null);
 const [history,setHistory]=useState<DeliveryHistoryItem[]|null>(null);const [balance,setBalance]=useState<DriverAvailableBalance|null>(null);const [summary,setSummary]=useState<DriverEarningsSummary|null>(null);
 const [errors,setErrors]=useState<Set<string>>(new Set());const [expired,setExpired]=useState(false);const [refreshing,setRefreshing]=useState(false);
 const documentRevision=useRef(0);const loadVersion=useRef(0);const queueVersion=useRef(0);const current=useRef<DeliveryDriver|null>(null);
 const markError=useCallback((key:string,error:unknown)=>{if(sessionExpired(error))setExpired(true);setErrors(prev=>new Set(prev).add(key))},[]);
 const clearError=useCallback((key:string)=>setErrors(prev=>{const n=new Set(prev);n.delete(key);return n}),[]);
 const refreshQueue=useCallback(async()=>{
  if(!online)return;const version=++queueVersion.current;
  try{const rows=await timeout(fetchDriverQueue());if(version!==queueVersion.current)return;setQueue(rows);cache(userId,rows);clearError('queue');
    try{const p=await timeout(fetchDeliveryProof(rows.map(r=>r.assignment_id)));if(version===queueVersion.current){setProofs(new Map(p.map(r=>[r.assignment_id,r])));clearError('proof')}}catch(e){if(version===queueVersion.current)markError('proof',e)}
  }catch(e){if(version===queueVersion.current)markError('queue',e)}
 },[online,userId,clearError,markError]);
 const refreshEarnings=useCallback(async()=>{
  if(!online)return;
  await Promise.all([
    timeout(fetchDriverDeliveryHistory(100)).then(v=>{setHistory(v);clearError('history')}).catch(e=>markError('history',e)),
    timeout(fetchDriverAvailableBalance()).then(v=>{setBalance(v);clearError('balance')}).catch(e=>markError('balance',e)),
    timeout(fetchDriverEarningsSummary()).then(v=>{setSummary(v);clearError('earnings')}).catch(e=>markError('earnings',e))
  ])
 },[online,clearError,markError]);
 const load=useCallback(async()=>{
  const version=++loadVersion.current;
  if(!online){const saved=readCache(userId);if(saved.length)setQueue(saved);if(!current.current)setProfileState('failed');return}
  setRefreshing(true);
  try{
    const profile=await timeout(supabase.from('delivery_drivers').select('*').eq('user_id',userId).maybeSingle().then(({data,error})=>{if(error)throw error;return data as DeliveryDriver|null}));if(version!==loadVersion.current)return;
    if(profile&&profile.user_id!==userId)throw new Error('profile mismatch');
    setDriver(profile);current.current=profile;setProfileState('ready');clearError('profile');
    if(!profile){clearDriverCache(userId);setQueue([]);setDocuments([]);return}
    const run=async<T,>(key:string,work:PromiseLike<T>,apply:(value:T)=>void)=>{try{const value=await timeout(work);if(version===loadVersion.current){apply(value);clearError(key)}}catch(e){if(version===loadVersion.current)markError(key,e)}};
    const documentRevisionAtLoad=documentRevision.current;
    const docs=run('documents',fetchDriverKycDocuments(profile.id),v=>{
      setDocuments(prev=>documentRevisionAtLoad===documentRevision.current?v:[
        ...v,...(prev??[]).filter(d=>d.driver_id===profile.id&&!v.some(fetched=>fetched.id===d.id))
      ]);
    });
    if(!profile.is_active||profile.verification_status!=='VERIFIED'){await docs;return}
    await Promise.all([
      docs,run('settings',fetchDeliverySettings(),setSettings),
      run('range',supabase.rpc('get_my_driver_request_preferences').then(({data,error})=>{if(error)throw error;return data as RequestPreferences}),setPreferences),
      run('invites',supabase.from('supplier_driver_relationships').select('id,invited_at,suppliers(trading_name,legal_name)').eq('driver_id',profile.id).eq('status','INVITED').then(({data,error})=>{if(error)throw error;return (data??[]).map(row=>{const s=row.suppliers as unknown as {trading_name:string|null;legal_name:string}|null;return{id:String(row.id),invited_at:String(row.invited_at),supplier_name:s?.trading_name||s?.legal_name||null}})}),setInvites),
      refreshQueue(),refreshEarnings()
    ])
  }catch(error){if(version===loadVersion.current){markError('profile',error);if(!current.current)setProfileState('failed')}}
  finally{if(version===loadVersion.current)setRefreshing(false)}
 },[online,userId,refreshQueue,refreshEarnings,clearError,markError]);
 useEffect(()=>{if(userId)void load();return()=>{loadVersion.current++;queueVersion.current++}},[load,userId]);
 useEffect(()=>{
  if(!driver?.id||!driver.is_active||driver.verification_status!=='VERIFIED'||!online)return;
  const timer=window.setInterval(()=>void refreshQueue(),15000);const onJob=()=>void refreshQueue();window.addEventListener('dairiq:driver-job-request',onJob);
  return()=>{window.clearInterval(timer);window.removeEventListener('dairiq:driver-job-request',onJob)};
 },[driver?.id,driver?.is_active,driver?.verification_status,online,refreshQueue]);
 // Reviews may arrive while the app remains open. Refresh only the small
 // rating payload while the profile is visible, without reloading documents or GPS.
 useEffect(()=>{
  if(!watchRating||!online||!driver?.id)return;
  const id=driver.id;let disposed=false;let request=0;
  const refresh=async()=>{
    if(document.visibilityState==='hidden')return;
    const sequence=++request;const version=loadVersion.current;
    try{
      const rating=await timeout(supabase.from('delivery_drivers').select('rating_avg,rating_count').eq('id',id).eq('user_id',userId).maybeSingle().then(({data,error})=>{if(error)throw error;return data}));
      if(disposed||sequence!==request||version!==loadVersion.current||!rating)return;
      setDriver(prev=>prev?.id===id&&prev.user_id===userId&&(prev.rating_count!==rating.rating_count||prev.rating_avg!==rating.rating_avg)?{...prev,...rating}:prev);
      if(current.current?.id===id&&current.current.user_id===userId)current.current={...current.current,...rating};
    }catch(error){if(!disposed&&sequence===request&&version===loadVersion.current&&sessionExpired(error))markError('session',error)}
  };
  const onVisible=()=>void refresh();void refresh();
  const timer=window.setInterval(onVisible,30000);
  document.addEventListener('visibilitychange',onVisible);
  window.addEventListener('focus',onVisible);
  return()=>{disposed=true;window.clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);window.removeEventListener('focus',onVisible)};
 },[watchRating,online,driver?.id,userId,markError]);
 const patchAssignment=(id:string,status:AssignmentStatus,stage:DeliveryAssignment['journey_stage'])=>{
   queueVersion.current++;
   setQueue(prev=>{const rows=(prev??[]).map(r=>r.assignment_id===id?{...r,assignment_status:status,journey_stage:stage??r.journey_stage}:r);cache(userId,rows);return rows})
 };
 const addDocument=(doc:DriverKycDocument)=>{
   const profile=current.current;
   if(!profile||doc.driver_id!==profile.id||profile.user_id!==userId)return;
   documentRevision.current++;
   setDocuments(prev=>[...(prev??[]).filter(d=>d.driver_id===doc.driver_id&&d.id!==doc.id),doc]);
 };
 const patchProof=(proof:DeliveryProof)=>{queueVersion.current++;setProofs(prev=>new Map(prev).set(proof.assignment_id,proof));setQueue(prev=>{const rows=prev?.map(r=>r.assignment_id===proof.assignment_id?{...r,has_proof:true}:r)??prev;if(rows)cache(userId,rows);return rows})};
 return {driver,setDriver,profileState,queue,setQueue,patchAssignment,settings,proofs,patchProof,preferences,setPreferences,invites,documents,addDocument,history,balance,summary,errors,expired,refreshing,load,refreshQueue,refreshEarnings,markError};
}
