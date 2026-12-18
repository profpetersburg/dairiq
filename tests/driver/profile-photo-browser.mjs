// Mobile Chromium test of the real private photo component with synthetic files and mock storage.
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function eventually(action, label, timeout = 5000) {
  const until = Date.now()+timeout;
  let last;
  while (Date.now()<until) {
    try { last=await action(); if (last) return last; } catch (err) { last=err; }
    await sleep(40);
  }
  throw new Error(label+': '+String(last));
}
const asScript = source => source.replace(/<\/script/gi, '<\\/script');
const transpile=async path=>ts.transpileModule(await readFile(path,'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2019,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}
}).outputText;
async function fixtureHtml(){
  const react=await readFile(join(dirname(require.resolve('react/package.json')),'umd/react.development.js'),'utf8');
  const reactDom=await readFile(join(dirname(require.resolve('react-dom/package.json')),'umd/react-dom.development.js'),'utf8');
  const modules={
    './journey':await transpile('components/driver/journey.ts'),
    'profile-photo':await transpile('components/driver/profile-photo.tsx'),
  };
  const boot=`
    const sources = ${JSON.stringify(modules)};
    const loaded = {};
    window.downloads=[];
    window.revoked=[];
    const revoke=URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL=url=>{window.revoked.push(url);revoke(url)};
    window.failPaths=new Set();
    window.corruptPaths=new Set();
    window.delays={};
    const imageBlob=async path=>{
      const canvas=document.createElement('canvas');canvas.width=12;canvas.height=8;
      const ctx=canvas.getContext('2d');ctx.fillStyle=path.includes('selfie')?'#cc7700':'#086644';ctx.fillRect(0,0,12,8);
      return new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    };
    const download=async path=>{
      window.downloads.push(path);
      if(window.failPaths.has(path))return {error:new Error('Request failed'),data:null};
      if(window.delays[path])await new Promise(resolve=>window.delays[path]=resolve);
      if(window.corruptPaths.has(path))return {data:new Blob(['not an image'],{type:'image/png'}),error:null};
      return {data:await imageBlob(path),error:null};
    };
    function load(name) {
      if(name==='react')return React;
      if(name==='react/jsx-runtime') {const jsx=(type,props,key)=>React.createElement(type,{...props,key});return {jsx,jsxs:jsx,Fragment:React.Fragment}}
      if(name==='lucide-react')return {Loader2:()=>React.createElement('span',null,'…'),RefreshCw:()=>React.createElement('span',null,'↻'),Truck:()=>React.createElement('span',null,'Truck')};
      if(name==='@/lib/preferences-context')return {usePreferences:()=>({t:(key,params)=>({'mp.drv.ui.selfie':'Driver selfie','mp.drv.ui.vehiclePhoto':'Vehicle photo','mp.drv.ui.photoLoadFailed':'Photo could not load.','mp.drv.ui.photoLoading':'Loading photo…','mp.drv.ui.photoMissing':'No vehicle photo uploaded.','mp.drv.ui.retryPhoto':'Retry '+params?.label,'mp.drv.ui.retry':'Retry'}[key]??key)})};
      if(name==='@/lib/supabase')return {supabase:{storage:{from:bucket=>{if(bucket!=='driver-kyc')throw Error('Wrong bucket');return {download}}}}};
      if(loaded[name])return loaded[name].exports;
      if(!sources[name])throw Error('Unknown fixture module '+name);
      const module={exports:{}};loaded[name]=module;
      new Function('require','module','exports',sources[name])(load,module,module.exports);
      return module.exports;
    }
    const {PrivateDriverPhoto}=load('profile-photo');
    const doc=(type,id)=>id?{id,driver_id:'driver',document_type:type,storage_path:'owner/'+id+'.png',created_at:'2026-12-18T00:00:00Z'}:null;
    function Fixture(){
      const [show,setShow]=React.useState(false);
      const [online,setOnline]=React.useState(true);
      const [selfie,setSelfie]=React.useState('selfie-first');
      const [vehicle,setVehicle]=React.useState('vehicle-first');
      Object.assign(window,{setShow,setOnline,setSelfie,setVehicle});
      return show?React.createElement(React.Fragment,null,
        React.createElement(PrivateDriverPhoto,{kind:'driver-selfie',document:doc('driver-selfie',selfie),online,documentsLoading:false,initials:'DD'}),
        React.createElement(PrivateDriverPhoto,{kind:'vehicle-photo',document:doc('vehicle-photo',vehicle),online,documentsLoading:false})):null;
    }
    ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Fixture));
  `;
  return '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script>'+asScript(react)+'</script><script>'+asScript(reactDom)+'</script><script>'+asScript(boot)+'</script></body></html>';
}

test('mobile Chromium renders private photos, updates them, retries failures and releases image URLs', {timeout:60000}, async()=>{
  const chrome=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(chrome,'Chrome must be installed on the staging CI runner');
  const html=await fixtureHtml();
  const server=createServer((req,res)=>{
    if(req.url==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(html);}
    else{res.writeHead(404);res.end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const directory=await mkdtemp(join(tmpdir(),'dairiq-photo-chrome-'));
  const browser=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking','--no-first-run','--no-default-browser-check','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+directory,'about:blank'],{stdio:['ignore','ignore','pipe']});
  let socket;
  let stderr='';
  browser.stderr.on('data',data=>{stderr=(stderr+data).slice(-4000)});
  let launchError;
  browser.on('error',err=>{launchError=err});
  try {
    const port=await eventually(async()=>{
      if(launchError)throw launchError;
      if(browser.exitCode!==null)throw Error(stderr);
      return Number((await readFile(join(directory,'DevToolsActivePort'),'utf8')).split('\n')[0]);
    },'Chrome debugging port',15000);
    const target=await eventually(async()=>{
      const response=await fetch('http://127.0.0.1:'+port+'/json/list');
      return (await response.json()).find(tab=>tab.type==='page');
    },'Chrome page');
    socket=new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{
      socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});
    });
    let sequence=0;
    const pending=new Map();
    socket.addEventListener('message',event=>{
      const result=JSON.parse(event.data);
      if(!pending.has(result.id))return;
      const entry=pending.get(result.id);pending.delete(result.id);clearTimeout(entry.timer);
      if(result.error)entry.reject(Error(JSON.stringify(result.error)));else entry.resolve(result.result);
    });
    const cdp=(method,params={})=>new Promise((resolve,reject)=>{
      const id=++sequence;
      const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},10000);
      pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));
    });
    const evaluate=async expression=>{
      const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if(result.exceptionDetails)throw Error(result.exceptionDetails.text+' '+result.exceptionDetails.exception?.description);
      return result.result.value;
    };
    const size=async width=>{
      await cdp('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:2,mobile:true});
      await cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    };
    const picture=label=>evaluate(`(()=>{const image=document.querySelector('img[alt="'+${JSON.stringify(label)}+'"]');return image?{src:image.src,loaded:image.complete&&image.naturalWidth===12}:null})()`);
    const loaded=async label=>{const p=await picture(label);return p?.loaded?p:null};
    const calls=()=>evaluate('window.downloads.slice()');
    await size(390);
    await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/'});
    await eventually(()=>evaluate('typeof window.setShow==="function"'),'portal mounts');
    assert.deepEqual(await calls(),[],'no requests until Profile opens');
    await evaluate('window.setShow(true)');
    const selfie=await eventually(()=>loaded('Driver selfie'),'selfie displays');
    const vehicle=await eventually(()=>loaded('Vehicle photo'),'vehicle displays');
    assert.ok(selfie.src.startsWith('blob:')&&vehicle.src.startsWith('blob:'),'both use in-memory URLs');
    assert.deepEqual((await calls()).sort(),['owner/selfie-first.png','owner/vehicle-first.png']);
    // Replacing a photo immediately shows the new upload, revoking the previous URL.
    await evaluate('window.setSelfie("selfie-new")');
    const replaced=await eventually(async()=>{const p=await loaded('Driver selfie');return p&&p.src!==selfie.src?p:null},'updated selfie displays');
    assert.ok(await evaluate(`window.revoked.includes(${JSON.stringify(selfie.src)})`));
    assert.equal((await loaded('Vehicle photo')).src,vehicle.src,'unrelated photo is untouched');
    // A delayed prior request cannot overwrite a newer photo.
    await evaluate('window.delays["owner/selfie-slow.png"]=true;window.setSelfie("selfie-slow")');
    await eventually(()=>evaluate('typeof window.delays["owner/selfie-slow.png"]==="function"'),'slow download begins');
    await evaluate('window.setSelfie("selfie-final")');
    const final=await eventually(async()=>{const p=await loaded('Driver selfie');return p&&p.src!==replaced.src?p:null},'latest selfie displays');
    await evaluate('window.delays["owner/selfie-slow.png"]()');await sleep(200);
    assert.equal((await loaded('Driver selfie')).src,final.src);
    // Request failures and corrupt image bytes must never leave a broken img element.
    await evaluate('window.failPaths.add("owner/vehicle-error.png");window.setVehicle("vehicle-error")');
    await eventually(()=>evaluate('!!document.querySelector(\'button[aria-label="Retry Vehicle photo"]\')'),'request failure shows retry');
    assert.equal(await picture('Vehicle photo'),null);
    await evaluate('window.failPaths.clear();document.querySelector(\'button[aria-label="Retry Vehicle photo"]\').click()');
    await eventually(()=>loaded('Vehicle photo'),'retry retrieves and displays photo');
    await evaluate('window.corruptPaths.add("owner/selfie-corrupt.png");window.setSelfie("selfie-corrupt")');
    await eventually(()=>evaluate('!!document.querySelector(\'button[aria-label="Retry Driver selfie"]\')'),'decode failure shows retry');
    assert.equal(await picture('Driver selfie'),null);
    await evaluate('window.corruptPaths.clear();document.querySelector(\'button[aria-label="Retry Driver selfie"]\').click()');
    const recovered=await eventually(()=>loaded('Driver selfie'),'decode retry succeeds');
    // Connectivity recovery retries without returning a revoked URL.
    await evaluate('window.setOnline(false)');
    await eventually(async()=>!(await picture('Driver selfie')),'offline fallback');
    await evaluate('window.setOnline(true)');
    const online=await eventually(()=>loaded('Driver selfie'),'automatic recovery on reconnect');
    assert.notEqual(online.src,recovered.src);
    assert.ok(await evaluate(`window.revoked.includes(${JSON.stringify(recovered.src)})`));
    const lastVehicle=await eventually(()=>loaded('Vehicle photo'),'vehicle recovers too');
    // Leaving the profile revokes both URLs. Reopening starts fresh authenticated reads.
    await evaluate('window.setShow(false)');
    await eventually(()=>evaluate(`window.revoked.includes(${JSON.stringify(online.src)})&&window.revoked.includes(${JSON.stringify(lastVehicle.src)})`),'unmount releases URLs');
    const count=(await calls()).length;
    await evaluate('window.setShow(true)');
    await eventually(()=>loaded('Driver selfie'),'selfie displays on reopen');
    await eventually(()=>loaded('Vehicle photo'),'vehicle displays on reopen');
    assert.equal((await calls()).length,count+2);
  } finally {
    socket?.close();
    browser.kill('SIGTERM');
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await sleep(200);
    await rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:100}).catch(()=>{});
  }
});
