'use client';
import { useEffect,useRef,useState } from 'react';
import { recordDeliveryLocation,type DeliveryDriver } from '@/lib/marketplace';
import { supabase } from '@/lib/supabase';
import type { Location } from './driver-home-map';
export function useDriverLocation(driver:DeliveryDriver|null,assignmentId:string|null,online:boolean,retry:number) {
 const [location,setLocation]=useState<Location|null>(null);const [status,setStatus]=useState('gpsPaused');const stamp=useRef(0);const sent=useRef(0);
 const consent=!!driver?.accepts_location_tracking;const eligible=!!driver?.is_active&&driver.verification_status==='VERIFIED'&&consent&&(driver.availability==='AVAILABLE'||!!assignmentId);
 useEffect(()=>{
  if(!eligible){setLocation(null);setStatus('gpsPaused');return}
  if(!navigator.geolocation){setLocation(null);setStatus('gpsUnavailable');return}
  let stopped=false;sent.current=0;setStatus('gpsWaiting');
  const position=async(p:GeolocationPosition)=>{
    if(stopped||p.coords.accuracy>100)return;
    stamp.current=Date.now();setLocation({lat:p.coords.latitude,lng:p.coords.longitude});
    if(!online){setStatus('gpsOffline');return}
    if(Date.now()-sent.current<10000)return;
    sent.current=Date.now();
    try{
      if(assignmentId)await recordDeliveryLocation({assignmentId,latitude:p.coords.latitude,longitude:p.coords.longitude,accuracyM:p.coords.accuracy,speedKmh:p.coords.speed==null?null:p.coords.speed*3.6,headingDeg:p.coords.heading});
      else {const {data,error}=await supabase.rpc('record_driver_presence_location',{p_latitude:p.coords.latitude,p_longitude:p.coords.longitude,p_accuracy_m:p.coords.accuracy});if(error||data!==true)throw error??new Error('GPS rejected')}
      if(!stopped)setStatus('gpsActive');
    }catch{if(!stopped){sent.current=0;setStatus('gpsUnavailable')}}
  };
  const fail=()=>{if(!stopped){setStatus('gpsUnavailable');setLocation(null)}};
  const id=navigator.geolocation.watchPosition(p=>void position(p),fail,{enableHighAccuracy:true,maximumAge:10000,timeout:25000});
  navigator.geolocation.getCurrentPosition(p=>void position(p),fail,{enableHighAccuracy:true,maximumAge:0,timeout:25000});
  const stale=window.setInterval(()=>{if(stamp.current&&Date.now()-stamp.current>90000){setStatus('gpsStale');setLocation(null)}},15000);
  return()=>{stopped=true;navigator.geolocation.clearWatch(id);window.clearInterval(stale)};
 },[eligible,assignmentId,online,retry]);
 return {location:eligible?location:null,status:eligible?status:'gpsPaused'};
}
