'use client';
import { useCallback,useEffect,useMemo,useRef,useState } from 'react';
import { Truck,Wallet,History,User,CheckCircle2,AlertTriangle,Loader2,ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { usePreferences } from '@/lib/preferences-context';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { driverRespondToAssignment,updateDriverProfile,formatMoney,type DriverQueueItem } from '@/lib/marketplace';
import { useDriverData,clearDriverCache } from '@/components/driver/use-driver-data';
import { useDriverLocation } from '@/components/driver/use-driver-location';
import Link from 'next/link';
import { LogoMark } from '@/components/brand/logo';
import { DriverPendingTour } from '@/components/driver/pending-tour';
import { DriverRegistration } from '@/components/driver/registration';
import { DriverHeader } from '@/components/driver/driver-header';
import { DutyCard,IdleCard } from '@/components/driver/duty-card';
import { DriverHomeMap } from '@/components/driver/driver-home-map';
import { OfferDialog } from '@/components/driver/offer-dialog';
import { JobCard } from '@/components/driver/job-card';
import { ActionSlider } from '@/components/driver/action-slider';
import { DriverDeliveryCodeSheet } from '@/components/driver/delivery-code-sheet';
import { ProblemSheet } from '@/components/driver/problem-sheet';
import { EarningsChart,DriverHistory } from '@/components/driver/earnings-chart';
import { AccountSecuritySettings } from '@/components/account/account-security-settings';
import { VerificationPanel } from '@/components/driver/verification-panel';
import { ProfilePanel,type RequestPreferences } from '@/components/driver/profile-panel';
import { isActive,isOffered,offerSeconds,nextAction,weekStats,sessionExpired,type DriverAction,timeout } from '@/components/driver/journey';
import { userFacingError } from '@/components/driver/proof-utils';
import { DriverPayoutRequest } from '@/components/driver/payout-request';
import { SupportChatWidget } from '@/components/support/support-chat-widget';
import { PushNotifications } from '@/components/driver/push-notifications';
import { playNotificationSound } from '@/lib/notification-sound';

const tabs=[['jobs',Truck,'tabJobs'],['earnings',Wallet,'tabEarnings'],['history',History,'tabHistory'],['profile',User,'ui.profile']] as const;
type Tab=typeof tabs[number][0];
export default function DriverPortalPage(){
 const {t,language,notificationSoundEnabled}=usePreferences();const {user,signOut}=useAuth();
 const [profileView,setProfileView]=useState<'overview'|'account'|'verification'>('overview');
 const [online,setOnline]=useState(true);const [tab,setTab]=useState<Tab>('jobs');const [busy,setBusy]=useState(false);const lock=useRef(false);
 const [codeOpen,setCodeOpen]=useState(false);
 const [problem,setProblem]=useState<'delay'|'fail'|null>(null);const [receipt,setReceipt]=useState<DriverQueueItem|null>(null);
 const [skipped,setSkipped]=useState<Set<string>>(new Set());const [gpsRetry,setGpsRetry]=useState(0);const readyRef=useRef<string|null>(null);
 const data=useDriverData(user?.id??'',online,tab==='profile'&&profileView==='overview');const {driver,queue,load,refreshQueue,refreshEarnings}=data;
 const active=queue?.find(isActive)??null;
 const offer=active?null:queue?.find(r=>isOffered(r)&&!skipped.has(r.assignment_id))??null;
 const gps=useDriverLocation(driver,active?.assignment_id??null,online,gpsRetry);
 const stats=useMemo(()=>data.history?weekStats(data.history):null,[data.history]);
 useEffect(()=>{const change=()=>setOnline(navigator.onLine);change();window.addEventListener('online',change);window.addEventListener('offline',change);return()=>{window.removeEventListener('online',change);window.removeEventListener('offline',change)}},[]);
 useEffect(()=>{if(!driver?.is_active||driver.verification_status!=='VERIFIED'||!offer||!notificationSoundEnabled)return;const play=()=>{if(offerSeconds(offer,Date.now())!==0)void playNotificationSound('driver')};play();const id=window.setInterval(play,3000);return()=>window.clearInterval(id)},[offer?.assignment_id,notificationSoundEnabled,driver?.is_active,driver?.verification_status]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{if(!active||active.journey_stage!=='AT_SUPPLIER'){readyRef.current=null;return}const ready=active.order_status==='DISPATCHED';if(ready&&readyRef.current===active.assignment_id)toast.success(t('mp.drv.ui.goodsReady'));readyRef.current=ready?null:active.assignment_id},[active?.assignment_id,active?.journey_stage,active?.order_status,t]); // eslint-disable-line react-hooks/exhaustive-deps

 const recover=async()=>{if(user?.id)clearDriverCache(user.id);try{await timeout(signOut(),4000)}catch{}window.location.assign('/signin?intent=driver')};
 const reportError=(error:unknown)=>{if(sessionExpired(error))data.markError('session',error);else toast.error(userFacingError(error,t('mp.drv.ui.writeFailed')))};
 const exclusive=async(fn:()=>Promise<void>)=>{
   if(lock.current||!online){if(!online)toast.error(t('mp.drv.ui.reconnect'));return false}
   lock.current=true;setBusy(true);try{await fn();return true}catch(e){reportError(e);return false}finally{lock.current=false;setBusy(false)}
 };
 const act=async(item:DriverQueueItem,action:DriverAction,reason?:string)=>{
  if(action==='ACCEPT'&&offerSeconds(item,Date.now())===0)return false;
  if(action==='COMPLETE'){setCodeOpen(true);return false}
  return exclusive(async()=>{
    const result=await driverRespondToAssignment(item.assignment_id,action,reason);
    data.patchAssignment(item.assignment_id,result.status,result.journey_stage);
    if(action==='ACCEPT'||action==='DECLINE')setSkipped(p=>new Set(p).add(item.assignment_id));
    if(action==='ARRIVE'&&result.journey_stage==='AT_BUYER')setCodeOpen(true);
    if(action==='ACCEPT'&&driver)data.setDriver({...driver,availability:'BUSY'});
    if(action==='FAIL'&&driver)data.setDriver({...driver,availability:'AVAILABLE'});
    toast.success(t('mp.drv.actionDone'));
    void refreshQueue();void refreshEarnings();
  })
 };
 const expire=useCallback(()=>{if(!offer)return;setSkipped(p=>new Set(p).add(offer.assignment_id));toast.info(t('mp.drv.ui.expired'));void refreshQueue()},[offer,refreshQueue,t]);
 const toggleDuty=()=>{if(!driver||driver.availability==='BUSY')return;if(driver.availability==='OFF_DUTY'&&!driver.accepts_location_tracking){setTab('profile');toast.info(t('mp.drv.ui.enableLocation'));return}void exclusive(async()=>{const updated=await updateDriverProfile({availability:driver.availability==='OFF_DUTY'?'AVAILABLE':'OFF_DUTY'});data.setDriver(updated);toast.success(t(updated.availability==='AVAILABLE'?'mp.drv.nowAvailable':'mp.drv.nowOffDuty'))})};
 const toggleTracking=(value:boolean)=>{if(!driver)return;void exclusive(async()=>{const updated=await updateDriverProfile({acceptsTracking:value,...(!value&&driver.availability==='AVAILABLE'?{availability:'OFF_DUTY' as const}:{})});data.setDriver(updated);toast.success(t('mp.drv.trackingUpdated'))})};
 const setRange=async(range:number)=>{await exclusive(async()=>{const {data:updated,error}=await supabase.rpc('update_my_driver_request_preferences',{p_request_radius_km:range,p_homeward_enabled:null});if(error)throw error;data.setPreferences(updated as RequestPreferences);toast.success(t('mp.drv.ui.rangeSaved'))})};
 const setHome=(label:string)=>void exclusive(async()=>{const position=await new Promise<GeolocationPosition>((resolve,reject)=>{if(!navigator.geolocation){reject(new Error('Location unavailable'));return}navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,maximumAge:0,timeout:20000})});const {data:updated,error}=await supabase.rpc('update_my_driver_request_preferences',{p_home_latitude:position.coords.latitude,p_home_longitude:position.coords.longitude,p_home_label:label.trim()||t('mp.drv.ui.homeLabel'),p_homeward_enabled:false});if(error)throw error;data.setPreferences(updated as RequestPreferences);toast.success(t('mp.drv.ui.homeSaved'))});
 const setHomeward=(v:boolean)=>void exclusive(async()=>{const {data:updated,error}=await supabase.rpc('update_my_driver_request_preferences',{p_homeward_enabled:v});if(error)throw error;data.setPreferences(updated as RequestPreferences);toast.success(t('mp.drv.ui.homeUpdated'))});
 const invite=(id:string,accept:boolean)=>void exclusive(async()=>{const {error}=await supabase.rpc('respond_to_driver_invite',{p_relationship_id:id,p_accept:accept,p_reason:null});if(error)throw error;toast.success(t(accept?'mp.drv.inviteAccepted':'mp.drv.inviteDeclined'));void load()});
 const submitProblem=async(reason:string,details:string,minutes:number)=>{if(!active)return false;if(problem==='fail')return act(active,'FAIL',t('mp.drv.ui.reason.'+reason)+(details?' — '+details:''));return exclusive(async()=>{const {error}=await supabase.rpc('submit_delivery_delay_claim',{p_assignment_id:active.assignment_id,p_claim_type:reason,p_delay_minutes:minutes,p_notes:details,p_latitude:null,p_longitude:null});if(error)throw error;toast.success(t('mp.drv.ui.reportSent'))})};
 const verifyCode=async(code:string):Promise<string|null>=>{
  if(!active||active.journey_stage!=='AT_BUYER'||lock.current||!online)return 'Reconnect and try again.';
  lock.current=true;setBusy(true);
  try{
    const {data:result,error}=await supabase.rpc('verify_buyer_delivery_code',{p_assignment_id:active.assignment_id,p_code:code});
    if(error)throw error;
    if(!result?.ok)return result?.error==='TOO_MANY_ATTEMPTS'?'Too many incorrect codes. Wait 10 minutes before trying again.':`Incorrect code. Ask the buyer to check it. ${result?.remaining_attempts??0} attempts remaining.`;
    data.patchAssignment(active.assignment_id,result.status,result.journey_stage);
    setReceipt(active);setCodeOpen(false);
    if(driver)data.setDriver({...driver,availability:'AVAILABLE'});
    toast.success(t('mp.drv.actionDone'));
    void refreshQueue();void refreshEarnings();return null;
  }catch(error){reportError(error);return 'Could not verify the code. Please try again.'}
  finally{lock.current=false;setBusy(false)}
 };
 const setSection=(next:Tab)=>{setTab(next);setProfileView('overview');window.scrollTo({top:0,behavior:'auto'})};
 const openProfileView=(view:'overview'|'account'|'verification')=>{setTab('profile');setProfileView(view);window.scrollTo({top:0,behavior:'auto'})};
 const openDocuments=()=>{openProfileView('overview');window.setTimeout(()=>document.getElementById('driver-documents')?.scrollIntoView({behavior:'smooth',block:'start'}),100)};
 useEffect(()=>{const view=new URLSearchParams(window.location.search).get('view');if(view==='account'||view==='verification'){setTab('profile');setProfileView(view)}},[]);
 if(data.expired)return <div className="mx-auto max-w-lg p-5"><section role="alert" className="space-y-3 rounded-2xl border bg-card p-5"><AlertTriangle className="text-warning"/><h1 className="font-display text-xl font-bold">{t('mp.drv.ui.sessionExpired')}</h1><Button onClick={()=>void recover()}>{t('mp.drv.ui.signInAgain')}</Button></section></div>;
 if(!driver&&data.profileState==='loading')return <div role="status" className="flex items-center justify-center gap-2 py-20"><Loader2 className="animate-spin"/>{t('mp.drv.ui.loading')}</div>;
 if(!driver&&data.profileState==='failed')return <div className="mx-auto max-w-lg space-y-3 p-5" role="alert"><h1 className="font-display text-xl font-bold">{t('mp.drv.ui.profileFailed')}</h1><Button onClick={()=>void load()} disabled={!online}>{t('mp.drv.ui.retry')}</Button><Button variant="outline" onClick={()=>void recover()} className="ml-2">{t('mp.drv.ui.signInAgain')}</Button></div>;
 if(!driver)return <div className="min-h-screen bg-background">
  <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur-md">
    <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-3">
      <div className="flex items-center gap-2"><LogoMark className="h-10 w-10 rounded-xl"/><div><p className="font-display font-bold">{language==='sw'?'Kuwa dereva':'Become a driver'}</p><p className="text-xs text-muted-foreground">DairiQ Driver</p></div></div>
      <div className="flex flex-wrap gap-2"><Button variant="outline" className="min-h-touch rounded-full" onClick={()=>openProfileView(profileView==='account'?'overview':'account')}>{profileView==='account'?t('mp.drv.review.back'):t('mp.drv.ui.accountSettings')}</Button><Button variant="ghost" className="min-h-touch rounded-full" onClick={()=>void recover()}>{t('mp.drv.ui.signOut')}</Button></div>
    </div>
  </header>
  <main className="mx-auto max-w-4xl px-4 py-5 sm:px-6">
    <ol className="mb-5 grid grid-cols-3 gap-2 text-center text-xs sm:text-sm" aria-label={language==='sw'?'Hatua za usajili':'Registration steps'}>
      {(language==='sw'?['Akaunti','Taarifa za dereva','Uthibitishaji']:['Account','Driver details','Verification']).map((label,i)=><li key={label} aria-current={i===1?'step':undefined} className={'rounded-xl border px-2 py-3 '+(i===1?'border-primary bg-primary/10 font-semibold text-primary':'text-muted-foreground')}>{i+1}. {label}</li>)}
    </ol>
    <div className="mb-3 flex justify-end"><Link className="text-sm font-semibold text-primary underline" href="/app/resume-onboarding">{language==='sw'?'Chagua aina nyingine ya akaunti':'Choose a different account type'}</Link></div>
    <div hidden={profileView==='account'}><DriverRegistration load={load} online={online}/></div>
    {profileView==='account'&&<div className="mx-auto max-w-2xl space-y-4"><h1 className="font-display text-xl font-bold">{t('mp.drv.ui.accountSettings')}</h1><AccountSecuritySettings driverStyle onSignOut={recover}/></div>}
  </main>
 </div>;
 const verified=driver.is_active&&driver.verification_status==='VERIFIED';const currency=data.summary?.currency??data.balance?.currency??active?.currency??data.history?.[0]?.currency??'KES';
 const next=active?nextAction(active):null;const receiptRow=data.history?.find(h=>h.assignment_id===receipt?.assignment_id&&h.assignment_status==='COMPLETED');
 const onDuty=driver.availability!=='OFF_DUTY';
 const errorKeys=Array.from(data.errors).filter(k=>k!=='session');
 return <div className="min-h-screen bg-background">
  <DriverHeader driver={driver} online={online} gps={gps.status==='gpsActive'} onProfile={()=>setSection('profile')}/>
  <div className="mx-auto max-w-6xl px-3 py-4 sm:px-6 pb-[calc(10rem+env(safe-area-inset-bottom))]">
   {verified&&<nav aria-label={t('mp.drv.ui.sections')} className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 gap-1 border-t bg-card p-1 pb-[calc(.25rem+env(safe-area-inset-bottom))] min-[960px]:static min-[960px]:mx-auto min-[960px]:mb-5 min-[960px]:max-w-xl min-[960px]:rounded-2xl min-[960px]:border">
    {tabs.map(([id,Icon,key])=><button type="button" key={id} aria-current={(verified?tab:'profile')===id?'page':undefined} disabled={!verified&&id!=='profile'} onClick={()=>setSection(id)} className={'min-h-14 flex flex-col items-center justify-center gap-1 rounded-xl px-1 text-xs font-medium min-[960px]:flex-row min-[960px]:text-sm disabled:opacity-40 '+((verified?tab:'profile')===id?'bg-primary/10 text-primary font-semibold':'text-muted-foreground')}><Icon className="h-5 w-5" aria-hidden/>{t('mp.drv.'+key)}</button>)}
   </nav>}
   {errorKeys.length>0&&<div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm"><span>{t('mp.drv.ui.refreshFailed')}: {errorKeys.map(k=>t('mp.drv.ui.section.'+k)).join(', ')}</span><Button className="min-h-11 rounded-full" variant="outline" onClick={()=>void load()} disabled={!online||data.refreshing}>{t('mp.drv.ui.retry')}</Button></div>}
   {driver.verification_status==='PENDING_VERIFICATION'&&data.documents!==null&&<DriverPendingTour key={driver.id} driverId={driver.id} status={driver.verification_status} onVerification={()=>openProfileView('verification')}/>}
   {!verified&&<div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3"><p role="status" className="text-sm text-warning">{t('mp.drv.ui.verificationRequired')}</p><Button variant="outline" className="min-h-touch rounded-full" onClick={()=>void load()} disabled={!online||data.refreshing}>{language==='sw'?'Angalia hali':'Check verification status'}</Button></div>}
   {(!verified||tab==='profile')?profileView==='account'?<div className="mx-auto max-w-3xl space-y-4 [&_button]:min-h-11"><Button variant="ghost" className="min-h-11 rounded-full" onClick={()=>openProfileView('overview')}><ArrowLeft className="mr-2 h-4 w-4"/>{t('mp.drv.review.back')}</Button><h1 className="font-display text-xl font-bold">{t('mp.drv.ui.accountSettings')}</h1><AccountSecuritySettings driverStyle onSignOut={recover}/><SupportChatWidget/></div>:profileView==='verification'?<><VerificationPanel driver={driver} documents={data.documents} onBack={()=>openProfileView('overview')} onDocuments={openDocuments}/><SupportChatWidget/></>:<><ProfilePanel driver={driver} preferences={data.preferences} invites={data.invites} documents={data.documents} online={online} verified={verified} busy={busy} onRange={setRange} onHome={setHome} onHomeward={setHomeward} onTracking={toggleTracking} onInvite={invite} onRefresh={()=>void load()} onUploaded={data.addDocument} onAccount={()=>openProfileView('account')} onVerification={()=>openProfileView('verification')} onSignOut={()=>void recover()}/>{verified&&online&&<div className="mt-4"><PushNotifications/></div>}<SupportChatWidget/></>:
   tab==='earnings'?<div className="space-y-4"><EarningsChart history={data.history} balance={data.balance} currency={currency}/>{online&&<DriverPayoutRequest/>}</div>:
   tab==='history'?(data.history?<DriverHistory history={data.history}/>:<p role="status">{t('mp.drv.historyLoading')}</p>):
   <div className="grid gap-4 min-[960px]:grid-cols-[1.05fr_1fr]">
    <div className="space-y-4"><DutyCard driver={driver} range={data.preferences?.request_radius_km??null} count={stats?.today.count??null} net={stats?.today.net??null} currency={currency} busy={busy} online={online} onToggle={toggleDuty}/><DriverHomeMap location={gps.location} range={data.preferences?.request_radius_km??null} onDuty={onDuty} job={active} gps={gps.status} online={online} onRetry={()=>setGpsRetry(n=>n+1)}/></div>
    <div>{receipt?<section className="space-y-4 rounded-[1.25rem] border bg-card p-5 text-center shadow-sm"><CheckCircle2 className="mx-auto h-12 w-12 text-success"/><h2 className="font-display text-2xl font-bold">{t('mp.drv.status.COMPLETED')}</h2><p>{receipt.order_number}</p>{receiptRow?<dl className="space-y-2 text-sm">{[['gross',receiptRow.fee_to_driver],['commission',receiptRow.driver_commission_amount],['net',receiptRow.net_earnings]].map(([k,v])=><div key={String(k)} className="flex justify-between gap-2"><dt>{t('mp.drv.ui.'+k)}</dt><dd>{formatMoney(Number(v),receiptRow.currency)}</dd></div>)}</dl>:<p className="text-sm text-muted-foreground">{t('mp.drv.ui.receiptLoading')}</p>}<Button className="h-14 w-full rounded-full bg-accent text-accent-foreground" onClick={()=>setReceipt(null)}>{t('mp.drv.ui.backRequests')}</Button></section>:
    active?<JobCard item={active} online={online} busy={busy} onReport={setProblem}/>:
    queue===null||data.errors.has('queue')?<section role="status" className="rounded-2xl border bg-card p-5"><p>{t(queue===null&&!data.errors.has('queue')?'mp.drv.ui.loading':'mp.drv.ui.queueFailed')}</p><Button variant="outline" className="mt-3 min-h-11" disabled={!online} onClick={()=>void refreshQueue()}>{t('mp.drv.ui.retry')}</Button></section>:
    <IdleCard on={onDuty} share={driver.accepts_location_tracking} range={data.preferences?.request_radius_km??null} busy={busy} online={online} onToggle={toggleDuty} onProfile={()=>setSection('profile')}/>}</div>
   </div>}
  </div>
  {verified&&active&&next&&!offer&&!receipt&&tab==='jobs'&&<ActionSlider key={active.assignment_id+':'+next.label} label={!online?t('mp.drv.ui.waitingConnection'):next.label==='completeJob'?'Enter buyer code':t('mp.drv.ui.'+next.label)} busy={busy} disabled={!online||!next.action} onConfirm={async()=>{if(next.action)await act(active,next.action)}}/>}
  {verified&&offer&&<OfferDialog key={offer.assignment_id} item={offer} online={online} busy={busy} onRespond={a=>void act(offer,a)} onExpired={expire}/>}
  {verified&&active?.journey_stage==='AT_BUYER'&&codeOpen&&<DriverDeliveryCodeSheet key={active.assignment_id} orderNumber={active.order_number} online={online} busy={busy} onClose={()=>setCodeOpen(false)} onVerify={verifyCode}/>}
  {verified&&active&&problem&&<ProblemSheet key={problem+active.assignment_id} kind={problem} online={online} onClose={()=>setProblem(null)} onSend={submitProblem}/>}
 </div>
}
