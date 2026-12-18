'use client';
/* eslint-disable @next/next/no-img-element -- External map tiles use their native dimensions. */
import { useEffect,useMemo,useRef,useState } from 'react';
import { Navigation, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePreferences } from '@/lib/preferences-context';
import type { DriverQueueItem } from '@/lib/marketplace';
export type Location = {lat:number;lng:number};
const TILE=256;
const project=(p:Location,z:number)=>{const n=TILE*2**z,lat=Math.max(-85,Math.min(85,p.lat))*Math.PI/180;return {x:(p.lng+180)/360*n,y:(1-Math.asinh(Math.tan(lat))/Math.PI)/2*n}};
const coord=(lat:number|null|undefined,lng:number|null|undefined):Location|null=>lat!=null&&lng!=null&&Number.isFinite(Number(lat))&&Number.isFinite(Number(lng))?{lat:Number(lat),lng:Number(lng)}:null;
export function DriverHomeMap({location,range,onDuty,job,gps,online,onRetry}:{location:Location|null;range:number|null;onDuty:boolean;job:DriverQueueItem|null;gps:string;online:boolean;onRetry:()=>void}) {
 const {t}=usePreferences();const canvas=useRef<HTMLDivElement>(null);const [size,setSize]=useState({width:320,height:288});const [tileError,setTileError]=useState(false);
 useEffect(()=>{if(!canvas.current)return;const ro=new ResizeObserver(([entry])=>setSize({width:entry.contentRect.width,height:entry.contentRect.height}));ro.observe(canvas.current);return()=>ro.disconnect()},[]);
 const supplier=coord(job?.supplier_lat,job?.supplier_lng),buyer=coord(job?.delivery_lat,job?.delivery_lng);
 const driver=location; const points=[driver,supplier,buyer].filter((x):x is Location=>!!x);
 const map=useMemo(()=>{
   if(!points.length)return null;
   const zooms=Array.from({length:15},(_,i)=>17-i);
   const fit=(z:number)=>{
     const p=points.map(x=>project(x,z));const radius=!job&&onDuty&&driver&&range!=null?range*1000/(156543.03392*Math.cos(driver.lat*Math.PI/180)/2**z):0;
     const minX=Math.min(...p.map(x=>x.x))-radius,maxX=Math.max(...p.map(x=>x.x))+radius,minY=Math.min(...p.map(x=>x.y))-radius,maxY=Math.max(...p.map(x=>x.y))+radius;
     return{radius,minX,maxX,minY,maxY};
   };
   const z=zooms.find(z=>{const f=fit(z);return f.maxX-f.minX<=size.width-68&&f.maxY-f.minY<=size.height-68})??3;
   const f=fit(z),left=(f.minX+f.maxX-size.width)/2,top=(f.minY+f.maxY-size.height)/2;
   const rel=(p:Location|null)=>{if(!p)return null;let x=project(p,z);return{x:x.x-left,y:x.y-top}};
   const tiles:{key:string;src:string;x:number;y:number}[]=[];
   const n=2**z;
   for(let x=Math.floor(left/TILE);x<=Math.floor((left+size.width)/TILE);x++)for(let y=Math.floor(top/TILE);y<=Math.floor((top+size.height)/TILE);y++){if(y<0||y>=n)continue;const wrapped=((x%n)+n)%n;tiles.push({key:`${z}/${x}/${y}`,src:`https://tile.openstreetmap.org/${z}/${wrapped}/${y}.png`,x:x*TILE-left,y:y*TILE-top})}
   return{tiles,radius:f.radius,driver:rel(driver),supplier:rel(supplier),buyer:rel(buyer)};
 // Coordinates are primitives, so background queue refresh does not reload the map.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[driver?.lat,driver?.lng,supplier?.lat,supplier?.lng,buyer?.lat,buyer?.lng,range,onDuty,Boolean(job),size.width,size.height]);
 const destination=job&&(['TO_SUPPLIER','AT_SUPPLIER'].includes(job.journey_stage)?(supplier?`${supplier.lat},${supplier.lng}`:job.supplier_address):buyer?`${buyer.lat},${buyer.lng}`:job.delivery_address);
 return <section className="overflow-hidden rounded-[1.25rem] border bg-card shadow-sm">
 <div ref={canvas} className="relative h-72 overflow-hidden bg-muted">
 {map?<>{online&&!tileError&&map.tiles.map(tile=><img key={tile.key} alt="" aria-hidden src={tile.src} referrerPolicy="strict-origin-when-cross-origin" width={256} height={256} style={{position:'absolute',left:tile.x,top:tile.y,maxWidth:'none'}} onError={()=>setTileError(true)} />)}
 <svg viewBox={`0 0 ${size.width} ${size.height}`} className="absolute inset-0 h-full w-full text-primary" role="img" aria-label={t('mp.drv.ui.map')}>
 {map.driver&&map.radius>0&&<circle cx={map.driver.x} cy={map.driver.y} r={map.radius} stroke="currentColor" strokeWidth="2" strokeDasharray="6 4" fill="currentColor" fillOpacity=".12"/>}
 {job&&map.supplier&&map.buyer&&<path d={`M ${map.driver?.x??map.supplier.x} ${map.driver?.y??map.supplier.y} ${['TO_BUYER','AT_BUYER'].includes(job.journey_stage)?'':`L ${map.supplier.x} ${map.supplier.y}`} L ${map.buyer.x} ${map.buyer.y}`} stroke="currentColor" strokeDasharray="7 4" strokeWidth="3" fill="none"/>}
 {([['S',map.supplier],['B',map.buyer]] as const).map(([label,p])=>p&&<g key={label}><circle cx={p.x} cy={p.y} r="14" fill="currentColor" stroke="white" strokeWidth="2"/><text x={p.x} y={p.y+4} fontSize="13" fontWeight="bold" textAnchor="middle" fill="white">{label}</text></g>)}
 {map.driver&&<g><circle cx={map.driver.x} cy={map.driver.y} r="18" fill="currentColor" fillOpacity=".25" className="motion-safe:animate-pulse"/><circle cx={map.driver.x} cy={map.driver.y} r="9" fill="currentColor" stroke="white" strokeWidth="3"/></g>}
 </svg>
 {online&&!tileError&&<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="absolute bottom-0 right-0 bg-card/95 px-1 text-xs text-foreground">© OpenStreetMap</a>}
 {(!online||tileError)&&<span role="status" className="absolute left-2 top-2 rounded bg-card px-2 py-1 text-xs">{t('mp.drv.ui.mapUnavailable')}</span>}
 </>:<div className="grid h-full place-content-center gap-2 text-center text-muted-foreground"><MapPin className="mx-auto h-8 w-8"/><p className="text-sm">{t('mp.drv.ui.waitingLocation')}</p></div>}
 </div>
 <div className="flex flex-wrap items-center justify-between gap-2 p-3"><div className="min-w-0"><p className="text-sm font-medium">{t('mp.drv.ui.'+gps)}</p>{job&&<p className="text-xs text-muted-foreground">{job.estimated_arrival_at?t('mp.drv.eta')+' '+new Date(job.estimated_arrival_at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):''} {t('mp.drv.ui.straightLine')}</p>}{!job&&onDuty&&range!=null&&<p className="text-xs text-muted-foreground">{t('mp.drv.ui.receiving',{km:range})}</p>}</div>
 {destination?<Button asChild variant="outline" className="min-h-11 rounded-full"><a target="_blank" rel="noreferrer" href={'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(destination)+'&travelmode=driving'}><Navigation className="mr-2 h-4 w-4"/>{t('mp.drv.ui.navigate')}</a></Button>:<Button variant="outline" className="min-h-11 rounded-full" onClick={()=>{setTileError(false);onRetry()}}>{t('mp.drv.ui.retry')}</Button>}
 </div></section>
}
