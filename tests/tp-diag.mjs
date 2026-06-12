import puppeteer from 'puppeteer-core';
const CHROME='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const b=await puppeteer.launch({executablePath:CHROME,headless:true,defaultViewport:{width:1000,height:1000},
  args:['--enable-gpu','--use-angle=metal','--ignore-gpu-blocklist','--window-size=1000,1000']});
const p=await b.newPage();
const errs=[]; p.on('console',m=>{if(m.type()==='error'&&!/favicon/i.test(m.text()))errs.push(m.text())});
p.on('pageerror',e=>errs.push('PAGEERR: '+e.message));
await p.goto('http://localhost:5411/',{waitUntil:'networkidle2',timeout:30000});
await p.evaluate(()=>{const b=[...document.querySelectorAll('button,div')].find(e=>e.textContent?.trim()==='HUNT ALONE');b&&b.click();});
await p.waitForFunction(()=>window.__ph&&window.__ph.thirdPerson,{timeout:12000});
await p.evaluate(()=>{const ph=window.__ph; ph.thirdPerson.enter(ph.player.position, ph.player.viewYaw);});
await p.evaluate(()=>window.__ph.thirdPerson.ready);
await new Promise(r=>setTimeout(r,1500)); // wait for GLB + dress
const diag=await p.evaluate(()=>{
  const ph=window.__ph, body=ph.thirdPerson.body;
  if(!body) return {body:false};
  let meshes=0, visMeshes=0, skin=0;
  body.group.traverse(o=>{ if(o.isMesh){meshes++; if(o.visible&&o.parent&&o.parent.visible)visMeshes++; if(/Wolf3D_Body|Wolf3D_Head|EyeLeft|EyeRight/.test(o.name))skin++;} });
  return { body:true, groupVisible:body.group.visible, children:body.group.children.length, meshes, visMeshes, skin,
    pos:{x:+body.group.position.x.toFixed(1),y:+body.group.position.y.toFixed(1),z:+body.group.position.z.toFixed(1)} };
});
console.log('BODY DIAG:', JSON.stringify(diag));
console.log('errors:', errs.length, errs.slice(0,3).join(' | '));
// point camera straight at the body from 2.5m to force it in frame
await p.evaluate(()=>{
  const ph=window.__ph, cam=ph.engine.camera, b=ph.thirdPerson.body.group;
  const p=b.position;
  cam.position.set(p.x, p.y+1.5, p.z+2.5);
  cam.lookAt(p.x, p.y+1.4, p.z);
});
await new Promise(r=>setTimeout(r,300));
await p.screenshot({path:'verification/realism/wave6-grounding/diag-body-front.png'});
await b.close();
