'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
export function useFeatureAvailability(key: string) {
 const [available,setAvailable] = useState(true);
 useEffect(()=>{
  let active=true;
  async function refresh(){
   const {data,error}=await supabase.from('platform_feature_registry').select('availability').eq('feature_key',key).maybeSingle();
   if(active && !error) setAvailable(!data || data.availability==='enabled');
  }
  void refresh();
  const timer=window.setInterval(()=>void refresh(),30000);
  window.addEventListener('focus',refresh);
  return ()=>{active=false;window.clearInterval(timer);window.removeEventListener('focus',refresh);};
 },[key]);
 return available;
}
