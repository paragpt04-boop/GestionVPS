/* Runs the real API and agent with simulated WireGuard: python web/dev.py, then node web/tests/app.test.cjs [folder] */
const {chromium,devices}=require('playwright'),assert=require('assert'),fs=require('fs');
const base='http://127.0.0.1:8099',url=base+'/control/gestionvps/',out=process.argv[2];
(async()=>{
  const b=await chromium.launch(),errors=[];
  const context=await b.newContext({viewport:{width:1280,height:850},acceptDownloads:true}),p=await context.newPage();p.setDefaultTimeout(8000);
  p.on('pageerror',e=>errors.push(e.message));
  const shot=n=>out&&p.screenshot({path:`${out}/${n}.png`});
  const save=async text=>{await p.click(`dialog button:text-is("${text}")`);await p.waitForSelector(`dialog button:text-is("${text}")`,{state:'detached'})};
  const act=async(name,text)=>{await p.click(`[aria-label="Acciones de ${name}"]`);await p.click(`dialog button:text-is("${text}")`)};
  await p.goto(url+'#planes');
  await p.click('text=Nuevo plan');await p.fill('dialog input >> nth=0','Mensual 50');await p.fill('dialog input >> nth=1','1');await p.fill('dialog input >> nth=2','2,5');await save('Crear plan');
  await p.waitForSelector('text=1 mes · 2,5 GB');
  await p.click('#tabs >> text=Clientes');
  const evil='<img src=x onerror=alert(1)>';
  for(const name of ['Ana López',evil]){
    await p.click('text=Nuevo cliente');await p.fill('dialog input >> nth=0',name);if(name[0]==='A')await p.selectOption('dialog select',{index:1});await save('Crear cliente');
    await p.waitForSelector('canvas.qr');
    if(name[0]==='A'){
      const [d]=await Promise.all([p.waitForEvent('download'),p.click('text=Descargar')]);
      assert.equal(d.suggestedFilename(),'Ana_Lopez.conf');
      const conf=fs.readFileSync(await d.path(),'utf8');assert(conf.includes('Endpoint = 203.0.113.9:51821')&&conf.includes('Address = 10.5.0.2/32'));await shot('perfil');
    }
    await p.click('dialog button:text-is("Cerrar")');
  }
  assert.equal(await p.locator('#view img').count(),0);
  await p.click('text=Nuevo cliente');await p.fill('dialog input >> nth=0','ana lópez');await p.click('dialog button:text-is("Crear cliente")');await p.waitForSelector('dialog >> text=Ese nombre ya existe');await p.click('dialog button:text-is("Cancelar")');
  await act('Ana López','Editar nombre y velocidad');await p.fill('dialog input >> nth=1','10');await save('Guardar cambios');await p.waitForSelector('text=↓ 10 Mbps');
  await context.request.post(base+'/_dev/traffic/'+encodeURIComponent('Ana López')+'/3000000000');
  await p.click('#reload');await p.waitForSelector('text=Se agotaron los GB');await shot('agotado');
  await act('Ana López','Plan, recargas y renovaciones');await p.fill('dialog input','x');await p.click('dialog button:text-is("Aplicar")');await p.waitForSelector('dialog >> text=Escribe los GB');
  await p.fill('dialog input','2,5');await shot('recarga');await save('Aplicar');await p.waitForSelector('text=2 GB de 5 GB');
  await act('Ana López','Suspender');await save('Suspender');await p.waitForSelector('tbody >> text=Suspendido');
  await act('Ana López','Reactivar');await save('Reactivar');await p.waitForSelector('tbody >> text=Suspendido',{state:'detached'});
  await act('Ana López','Renovar claves');await save('Renovar claves');await p.waitForSelector('canvas.qr');await p.click('dialog button:text-is("Cerrar")');
  await act('Ana López','Historial de tráfico');await p.waitForSelector('dialog td:text-is("3 GB")');await p.click('dialog button:text-is("Cerrar")');
  await act(evil,'Eliminar');await save('Eliminar');assert.equal(await p.locator('.clients tbody tr').count(),1);
  await p.fill('input[type=search]','zzz');await p.waitForSelector('text=Ningún cliente coincide');
  await p.waitForTimeout(5600);assert(await p.evaluate(()=>document.activeElement.type==='search'),'search focus');await p.fill('input[type=search]','');
  await p.click('#tabs >> text=Actividad');await p.waitForSelector('text=Claves renovadas');
  await p.click('#tabs >> text=Sistema');await p.waitForSelector('text=Reenvío IP');
  await p.click('#tabs >> text=Resumen');await p.waitForSelector('text=Consumo diario');await shot('resumen');
  const cached=await p.evaluate(async()=>{await navigator.serviceWorker.ready;const r=[];for(const k of await caches.keys())for(const q of await (await caches.open(k)).keys())r.push(q.url);return r});
  assert(cached.length&&!cached.some(u=>u.includes('/api/')),'cache');
  const cdp=await context.newCDPSession(p);assert.deepEqual((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors.filter(e=>e.errorId!=='in-incognito'),[]);
  const w=await (await b.newContext({viewport:{width:1040,height:700}})).newPage();
  for(const [name,down] of [['PC de oficina',200],['Cliente con un nombre bastante largo',4]])await context.request.post(url+'api/clients',{headers:{'X-GestionVPS':'web'},data:{name,download_mbps:down,upload_mbps:1}});
  await context.request.post(base+'/_dev/traffic/PC%20de%20oficina/1234567890123');await context.request.post(base+'/_dev/traffic/'+encodeURIComponent('Ana López')+'/1876543210');
  await w.goto(url+'#clientes');await w.waitForSelector('.clients');assert(await w.evaluate(()=>{const e=document.querySelector('.listbox');return e.scrollWidth<=e.clientWidth}),'lista cortada');if(out)await w.screenshot({path:`${out}/lista.png`});
  await w.click('[aria-label="Editar · PC de oficina"]');await w.waitForSelector('dialog >> text=Editar cliente');await w.click('dialog button:text-is("Cancelar")');await w.click('[aria-label="Plan · PC de oficina"]');await w.waitForSelector('dialog >> text=Plan y saldo');
  const m=await (await b.newContext({...devices['Pixel 7']})).newPage();m.on('pageerror',e=>errors.push(e.message));
  for(const tab of ['resumen','clientes','planes','actividad','sistema']){await m.goto(url+'#'+tab);await m.waitForSelector('#view .card');
    assert(await m.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'desborda '+tab);if(out)await m.screenshot({path:`${out}/movil-${tab}.png`})}
  await context.request.post(base+'/_dev/session/0');await p.click('#reload');await p.waitForSelector('text=Entra en RED JSUS');
  await context.request.post(base+'/_dev/session/1');await p.click('#reload');await p.waitForSelector('text=Consumo diario');
  assert.deepEqual(errors,[]);await b.close();console.log('web: correcto');
})().catch(e=>{console.error(e);process.exit(1)});
