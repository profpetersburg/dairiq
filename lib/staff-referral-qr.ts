import qrcode from 'qrcode-generator';

export const referralKinds = ['any','farmer','driver','vet','supplier'] as const;
export type ReferralKind = typeof referralKinds[number];
export const referralLabels: Record<ReferralKind,string> = {
  any: 'Any account type', farmer: 'Farmer', driver: 'Driver', vet: 'Veterinarian', supplier: 'Supplier',
};

export function buildStaffReferralLink(origin:string,referral:string,kind:ReferralKind='any'):string|null {
  const code=referral.trim().toUpperCase();
  if (!/^[A-Z0-9]{8,32}$/.test(code)||!referralKinds.includes(kind)) return null;
  try {
    const base=new URL(origin);
    const local=base.hostname==='localhost'||base.hostname==='127.0.0.1'||base.hostname==='[::1]';
    if (base.protocol!=='https:'&&!(base.protocol==='http:'&&local))return null;
    if (base.username||base.password||base.pathname!=='/'||base.search||base.hash) return null;
    const target=new URL('/signup',base.origin);
    target.searchParams.set('ref',code);
    // Farmer is the default signup screen; the other roles use existing intent names.
    if(kind!=='any')target.searchParams.set('intent',kind==='vet'?'veterinarian':kind);
    return target.href;
  }catch{return null;}
}

export type ReferralQr = {url:string;modules:boolean[][];size:number;path:string};
const quietZone=4;
export function createStaffReferralQr(origin:string,referral:string,kind:ReferralKind='any'):ReferralQr|null {
  const url=buildStaffReferralLink(origin,referral,kind);
  if(!url)return null;
  const qr=qrcode(0,'M');
  qr.addData(url,'Byte');
  qr.make();
  const count=qr.getModuleCount();
  const modules=Array.from({length:count},(_,row)=>Array.from({length:count},(_,col)=>qr.isDark(row,col)));
  // Explicit four-module white quiet zone and crisp dark squares. No logos or overlays.
  const path=modules.flatMap((row,y)=>row.flatMap((dark,x)=>dark?'M'+(x+quietZone)+' '+(y+quietZone)+'h1v1h-1z':[])).join('');
  return {url,modules,size:count+2*quietZone,path};
}

/** Integer-scale raster of the same matrix displayed in the SVG, for PNG export and scan tests. */
export function rasterizeStaffReferralQr(qr:ReferralQr,scale=8):{size:number;data:Uint8ClampedArray} {
  if(!Number.isInteger(scale)||scale<1||scale>16)throw new Error('Invalid QR scale');
  const size=qr.size*scale;
  const data=new Uint8ClampedArray(size*size*4).fill(255);
  for(let y=0;y<qr.modules.length;y++)for(let x=0;x<qr.modules[y].length;x++)if(qr.modules[y][x]){
    for(let dy=0;dy<scale;dy++)for(let dx=0;dx<scale;dx++){
      const i=((y*scale+quietZone*scale+dy)*size+x*scale+quietZone*scale+dx)*4;
      data[i]=data[i+1]=data[i+2]=0;
    }
  }
  return {size,data};
}
