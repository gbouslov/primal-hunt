import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
const CHROME='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT='verification/realism/wave4-tpfix';
mkdirSync(OUT,{recursive:true});
const b=await puppeteer.launch({executablePath:CHROME,headless:true,defaultViewport:{width:1280,height:800},
  args:['--enable-gpu','--use-angle=metal','--ignore-gpu-blocklist','--window-size=1280,800']});
const p=await b.newPage();
const errs=[]; p.on('console',m=>{if(m.type()==='error'&&!/favicon/i.test(m.text()))errs.push(m.text())});
await p.goto('http://localhost:5411/',{waitUntil:'networkidle2',timeout:30000});
await p.waitForSelector('.ph-lobby',{timeout:10000}).catch(()=>{});
await p.evaluate(()=>{const b=[...document.querySelectorAll('button,div')].find(e=>e.textContent?.trim()==='HUNT ALONE');b&&b.click();});
await p.waitForFunction(()=>window.__ph&&window.__ph.thirdPerson,{timeout:12000});
await new Promise(r=>setTimeout(r,800));
await p.screenshot({path:`${OUT}/01-fp.png`});
await p.evaluate(()=>{const ph=window.__ph; ph.thirdPerson.enter(ph.player.position, ph.player.viewYaw);});
await p.evaluate(()=>window.__ph.thirdPerson.ready);
await new Promise(r=>setTimeout(r,900));
await p.screenshot({path:`${OUT}/02-tp-back.png`});
const m1=await p.evaluate(()=>{
  const ph=window.__ph, cam=ph.engine.camera, pl=ph.player;
  const yaw=pl.viewYaw; const pf={x:-Math.sin(yaw),z:-Math.cos(yaw)};
  // camera looks ~at the player, so (player - camera) ~ view dir. If it aligns with
  // the player FORWARD, the camera is behind and sees the BACK.
  const vx=pl.position.x-cam.position.x, vz=pl.position.z-cam.position.z;
  const cl=Math.hypot(vx,vz)||1; const dot=(vx/cl)*pf.x+(vz/cl)*pf.z;
  const dist=Math.hypot(cam.position.x-pl.position.x, cam.position.z-pl.position.z);
  return {dot:+dot.toFixed(3), dist:+dist.toFixed(2), enabled:ph.thirdPerson.enabled};
});
await p.evaluate(()=>{for(let i=0;i<6;i++)window.__ph.thirdPerson.zoom(-400);});
await new Promise(r=>setTimeout(r,700));
await p.screenshot({path:`${OUT}/03-tp-zoomed-in.png`});
const distIn=await p.evaluate(()=>{const ph=window.__ph,cam=ph.engine.camera,pl=ph.player;return +Math.hypot(cam.position.x-pl.position.x,cam.position.z-pl.position.z).toFixed(2);});
await p.evaluate(()=>{for(let i=0;i<14;i++)window.__ph.thirdPerson.zoom(+400);});
await new Promise(r=>setTimeout(r,700));
await p.screenshot({path:`${OUT}/04-tp-zoomed-out.png`});
const distOut=await p.evaluate(()=>{const ph=window.__ph,cam=ph.engine.camera,pl=ph.player;return +Math.hypot(cam.position.x-pl.position.x,cam.position.z-pl.position.z).toFixed(2);});
console.log('TP base:',JSON.stringify(m1));
console.log('zoom dist rest=',m1.dist,'in=',distIn,'out=',distOut);
console.log('CAMERA-SEES-BACK (dot>0.7):', m1.dot>0.7?'PASS':'FAIL dot='+m1.dot);
console.log('ZOOM (in<rest<out):', (distIn<m1.dist && distOut>m1.dist)?'PASS':'FAIL');
console.log('console errors:',errs.length);
await b.close();
