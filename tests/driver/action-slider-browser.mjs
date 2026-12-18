// Isolated mobile Chromium interaction test of the real React slider, using
// the production Tailwind stylesheet. The fixture has no auth, network or order writes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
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
  const cssDir='.next/static/css';
  const sheets=(await readdir(cssDir)).filter(n=>n.endsWith('.css'));
  assert.ok(sheets.length,'production CSS is present');
  const css=(await Promise.all(sheets.map(n=>readFile(join(cssDir,n),'utf8')))).join('\n');
  const react=await readFile(join(dirname(require.resolve('react/package.json')),'umd/react.development.js'),'utf8');
  const reactDom=await readFile(join(dirname(require.resolve('react-dom/package.json')),'umd/react-dom.development.js'),'utf8');
  const modules={
    './journey':await transpile('components/driver/journey.ts'),
    './slider-gesture':await transpile('components/driver/slider-gesture.ts'),
    'slider':await transpile('components/driver/action-slider.tsx'),
  };
  const boot=`
    const sources = ${JSON.stringify(modules)};
    const loaded = {};
    function load(name) {
      if(name==='react')return React;
      if(name==='react/jsx-runtime') {const jsx=(type,props,key)=>React.createElement(type,{...props,key});return {jsx,jsxs:jsx,Fragment:React.Fragment}}
      if(name==='lucide-react')return {ChevronRight:()=>React.createElement('span',null,'›'),Loader2:()=>React.createElement('span',null,'…')};
      if(name==='@/lib/preferences-context')return {usePreferences:()=>({t:(key,params)=>key.endsWith('slideLabel')?'Slide: '+params.label:key.endsWith('updating')?'Updating…':'Drag the handle'})};
      if(loaded[name])return loaded[name].exports;
      if(!sources[name])throw Error('Unknown fixture module '+name);
      const module={exports:{}}; loaded[name]=module;
      new Function('require','module','exports',sources[name])(load,module,module.exports);
      return module.exports;
    }
    const {ActionSlider}=load('slider');
    window.confirmations=0;
    function Fixture(){
      const [busy,setBusy]=React.useState(false);
      const [disabled,setDisabled]=React.useState(false);
      window.setDisabled=setDisabled;
      const onConfirm=async()=>{window.confirmations++;setBusy(true);await new Promise(resolve=>{window.finishConfirm=resolve});setBusy(false)};
      return React.createElement(ActionSlider,{label:'Arrive at supplier',busy,disabled,onConfirm});
    }
    ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Fixture));
  `;
  return '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style></head><body style="min-height:1200px"><div id="root"></div><script>'+asScript(react)+'</script><script>'+asScript(reactDom)+'</script><script>'+asScript(boot)+'</script></body></html>';
}

test('mobile Chromium slider tracks touch immediately, cancels short swipes and sends a complete swipe once', {timeout:60000}, async()=>{
  const chrome=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(chrome,'Chrome must be installed on the staging CI runner');
  const html=await fixtureHtml();
  const server=createServer((req,res)=>{
    if(req.url==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(html);}
    else{res.writeHead(404);res.end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const directory=await mkdtemp(join(tmpdir(),'dairiq-slider-chrome-'));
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
    const info=()=>evaluate(`(()=>{
      const track=document.querySelector('[data-driver-slider-track]'),thumb=document.querySelector('[data-driver-slider-thumb]');
      if(!thumb||!track)return null;const rect=thumb.getBoundingClientRect();
      return {x:rect.left+rect.width/2,y:rect.top+rect.height/2,travel:track.clientWidth-thumb.offsetWidth,position:new DOMMatrixReadOnly(getComputedStyle(thumb).transform).m41,duration:getComputedStyle(thumb).transitionDuration,disabled:thumb.disabled,count:window.confirmations,scroll:window.scrollY};
    })()`);
    const near=(a,b,tolerance=3)=>Math.abs(a-b)<=tolerance;
    const touch=(type,x,y)=>cdp('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'||type==='touchCancel'?[]:[{x,y,id:1,radiusX:3,radiusY:3}]});
    await size(390);
    await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/'});
    let initial=await eventually(info,'slider mounts');
    assert.ok(initial.travel>150,'track has usable measured width');
    await sleep(150); // allow initial ResizeObserver measurement
    initial=await info();

    // An incomplete swipe follows the finger in both directions with no transition.
    await touch('touchStart',initial.x,initial.y);
    await touch('touchMove',initial.x+initial.travel*.43,initial.y);
    const moved=await eventually(async()=>{const p=await info();return near(p.position,initial.travel*.43)?p:null},'thumb follows first touch move');
    assert.equal(moved.duration,'0s');
    await touch('touchMove',initial.x+initial.travel*.21,initial.y);
    await eventually(async()=>near((await info()).position,initial.travel*.21),'thumb follows reverse touch');
    await touch('touchEnd');
    await eventually(async()=>near((await info()).position,0),'short swipe returns to start');
    assert.equal((await info()).count,0);
    assert.equal((await info()).scroll,0,'gesture does not scroll the page');

    // A long swipe snaps to the actual end, keeps the busy spinner there, and confirms once.
    initial=await info();
    await touch('touchStart',initial.x,initial.y);
    await touch('touchMove',initial.x+initial.travel*.5,initial.y);
    await eventually(async()=>near((await info()).position,initial.travel*.5),'thumb follows mid swipe');
    await touch('touchMove',initial.x+initial.travel*.94,initial.y);
    await eventually(async()=>near((await info()).position,initial.travel*.94),'thumb follows near end');
    await touch('touchEnd');
    const ended=await eventually(async()=>{const p=await info();return p.count===1&&p.disabled&&near(p.position,p.travel)?p:null},'valid swipe snaps to end and confirms');
    await touch('touchStart',ended.x,ended.y);await touch('touchEnd');
    assert.equal((await info()).count,1,'busy slider cannot submit again');
    await evaluate('window.finishConfirm()');
    await eventually(async()=>{const p=await info();return !p.disabled&&near(p.position,0)},'slider resets after server settles');

    // Verify another mobile width and a cancelled gesture.
    await size(320);await sleep(200);
    initial=await info();assert.ok(initial.travel>100);
    await touch('touchStart',initial.x,initial.y);
    await touch('touchMove',initial.x+initial.travel*.7,initial.y);
    await eventually(async()=>near((await info()).position,initial.travel*.7),'narrow width tracks touch');
    await touch('touchCancel');
    await eventually(async()=>near((await info()).position,0),'cancelled gesture resets');
    assert.equal((await info()).count,1);

    // Keyboard accessibility and disabled state remain intact.
    await evaluate("document.querySelector('[data-driver-slider-thumb]').focus()");
    await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await eventually(async()=>(await info()).count===2,'keyboard confirms once');
    await evaluate('window.finishConfirm()');
    await eventually(async()=>near((await info()).position,0),'keyboard action settles');
    await evaluate('window.setDisabled(true)');
    initial=await eventually(async()=>{const p=await info();return p.disabled?p:null},'disabled state');
    await touch('touchStart',initial.x,initial.y);
    await touch('touchMove',initial.x+initial.travel,initial.y);
    await touch('touchEnd');
    assert.equal((await info()).count,2,'disabled slider never confirms');
  } finally {
    socket?.close();
    browser.kill('SIGTERM');
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await sleep(200);
    await rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:100}).catch(()=>{});
  }
});
