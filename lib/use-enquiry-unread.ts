'use client';
import { useEffect,useState } from 'react';
import { supabase } from '@/lib/supabase';
import { enquiryScope,unreadField,type EnquiryRole } from '@/lib/marketplace-enquiries';

/** Event-driven unread conversation count; no background polling. */
export function useEnquiryUnread(role: EnquiryRole,scope: string|undefined) {
  const [state,setState]=useState<{scope:string;count:number}|null>(null);
  useEffect(()=>{
    if(!scope) return;
    let active=true;
    let generation=0;
    const load=async()=>{
      if(document.hidden) return;
      const g=++generation;
      const {count,error}=await supabase.from('marketplace_enquiries').select('id',{count:'exact',head:true})
        .eq(enquiryScope(role),scope).gt(unreadField(role),0);
      if(active && g===generation && !error) setState({scope:role+scope,count:count??0});
    };
    const refresh=()=>{void load()};
    const channel=supabase.channel('marketplace-enquiry-unread:'+role+':'+scope+':'+crypto.randomUUID())
      .on('postgres_changes',{event:'*',schema:'public',table:'marketplace_enquiries',filter:`${enquiryScope(role)}=eq.${scope}`},refresh)
      .subscribe(status=>{if(status==='SUBSCRIBED') refresh()});
    refresh();
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    return()=>{active=false;window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);void supabase.removeChannel(channel)};
  },[role,scope]);
  return state?.scope===role+scope?state.count:0;
}
