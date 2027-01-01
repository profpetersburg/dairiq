'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
export function useFeatureAvailability(key: string, requireConfirmed = false) {
 const [available,setAvailable] = useState(!requireConfirmed);
 useEffect(()=>{
  let active=true;
  let request=0;
  async function refresh(){
   const id=++request;
   try {
    const {data,error}=await supabase.from('platform_feature_registry').select('availability').eq('feature_key',key).maybeSingle();
    if (!active || id!==request) return;
    if (error) { if (requireConfirmed) setAvailable(false); return; }
    setAvailable(data?.availability === 'enabled' || (!requireConfirmed && !data));
   } catch {
    if (active && id===request && requireConfirmed) setAvailable(false);
   }
  }
  if (requireConfirmed) setAvailable(false);
  void refresh();
  const timer=window.setInterval(()=>void refresh(),30000);
  window.addEventListener('focus',refresh);
  return ()=>{active=false;window.clearInterval(timer);window.removeEventListener('focus',refresh);};
 },[key, requireConfirmed]);
 return available;
}
