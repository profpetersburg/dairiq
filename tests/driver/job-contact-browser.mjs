// Render actual job cards in mobile Chromium with synthetic contacts; no calls are placed.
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
    '@/lib/marketplace-phone':await transpile('lib/marketplace-phone.ts'),
    'job-card':await transpile('components/driver/job-card.tsx'),
  };
  const boot=`
    const sources = ${JSON.stringify(modules)};
    const loaded = {};
    function load(name) {
      if(name==='react')return React;
      if(name==='react/jsx-runtime'){const jsx=(type,props,key)=>React.createElement(type,{...props,key});return {jsx,jsxs:jsx,Fragment:React.Fragment}}
      if(name==='lucide-react')return new Proxy({},{get:()=>()=>React.createElement('span',{'aria-hidden':true},'')});
      if(name==='@/components/ui/button')return {Button:({asChild,variant,children,...props})=>asChild?React.cloneElement(children,props):React.createElement('button',props,children)};
      if(name==='@/lib/marketplace')return {formatMoney:(v,c)=>c+' '+v};
      if(name==='@/lib/preferences-context')return {usePreferences:()=>({t:key=>({'mp.drv.ui.callSupplier':'Call supplier','mp.drv.ui.callBuyer':'Call buyer','mp.drv.ui.supplierPhoneUnavailable':'Supplier phone unavailable.','mp.drv.ui.buyerPhoneUnavailable':'Buyer delivery phone unavailable.'}[key]??key)})};
      if(loaded[name])return loaded[name].exports;
      if(!sources[name])throw Error('Unknown fixture module '+name);
      const module={exports:{}};loaded[name]=module;
      new Function('require','module','exports',sources[name])(load,module,module.exports);
      return module.exports;
    }
    const {JobCard}=load('job-card');
    const fixture={assignment_status:'ACCEPTED',journey_stage:'TO_SUPPLIER',order_status:'ACCEPTED',order_number:'TEST-ORDER',supplier_name:'Test Supplier',supplier_address:'Collection address',delivery_address:'Delivery address',supplier_phone:'+254 700 000 001',recipient_phone:'+254 700 000 002',currency:'KES',fee_to_driver:100,total_amount:1000};
    function Fixture(){
      const [item,setItem]=React.useState(fixture);
      const [online,setOnline]=React.useState(true);
      Object.assign(window,{patchJob:patch=>setItem(previous=>({...previous,...patch})),setOnline});
      return React.createElement(JobCard,{item,online,busy:false,onReport:()=>{},onProof:()=>{},proof:false});
    }
    ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Fixture));
  `;
  return '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script>'+asScript(react)+'</script><script>'+asScript(reactDom)+'</script><script>'+asScript(boot)+'</script></body></html>';
}

test('active mobile job shows separate supplier and buyer dial links, and hides unavailable contacts', {timeout:60000}, async()=>{
  const chrome=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(chrome,'Chrome must be installed on the staging CI runner');
  const html=await fixtureHtml();
  const server=createServer((req,res)=>{
    if(req.url==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(html);}
    else{res.writeHead(404);res.end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const directory=await mkdtemp(join(tmpdir(),'dairiq-contacts-chrome-'));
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
    const links=()=>evaluate(`Array.from(document.querySelectorAll('a[href^="tel:"]')).map(a=>({label:a.textContent.trim(),href:a.getAttribute('href'),card:a.parentElement.textContent}))`);
    await size(390);
    await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/'});
    let visible=await eventually(async()=>{const rows=await links();return rows.length===2?rows:null},'both contact links mount');
    assert.deepEqual(visible.map(({label,href})=>({label,href})),[
      {label:'Call supplier',href:'tel:+254700000001'},
      {label:'Call buyer',href:'tel:+254700000002'}
    ]);
    assert.match(visible[0].card,/Collection address/);
    assert.match(visible[1].card,/Delivery address/);
    await evaluate('window.patchJob({journey_stage:"TO_BUYER",assignment_status:"IN_TRANSIT"})');
    await eventually(async()=>(await links()).length===2,'both remain available on route to buyer');
    await evaluate('window.setOnline(false)');
    assert.equal((await links()).length,2,'voice dial links do not require internet');
    await evaluate('window.patchJob({recipient_phone:null})');
    visible=await eventually(async()=>{const rows=await links();return rows.length===1?rows:null},'missing buyer has no callable link');
    assert.equal(visible[0].label,'Call supplier');
    assert.ok(await evaluate('document.body.textContent.includes("Buyer delivery phone unavailable.")'));
    await evaluate('window.patchJob({supplier_phone:"*123#",recipient_phone:"+254700000002"})');
    visible=await eventually(async()=>{const rows=await links();return rows.length===1&&rows[0].label==='Call buyer'?rows:null},'malformed supplier number cannot be dialled');
    assert.equal(visible[0].href,'tel:+254700000002');
    await evaluate('window.patchJob({supplier_phone:"+254700000001",assignment_status:"ASSIGNED",journey_stage:"OFFERED"})');
    await eventually(async()=>(await links()).length===0,'unaccepted jobs cannot show contact links');
    await evaluate('window.patchJob({assignment_status:"COMPLETED",journey_stage:"COMPLETED"})');
    assert.equal((await links()).length,0,'completed jobs cannot show contact links');
  } finally {
    socket?.close();
    browser.kill('SIGTERM');
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await sleep(200);
    await rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:100}).catch(()=>{});
  }
});
