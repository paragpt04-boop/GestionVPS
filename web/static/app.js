'use strict';
const $=s=>document.querySelector(s);
/* Every text reaches the page through this helper as text, never as HTML. */
function h(tag,props={},...children){
  const el=document.createElement(tag);
  for(const [k,v] of Object.entries(props)){
    if(v===false||v==null)continue;
    if(k.startsWith('on'))el.addEventListener(k.slice(2),v);
    else el.setAttribute(k,v===true?'':v);
  }
  el.append(...children.flat().filter(c=>c!==null&&c!==undefined&&c!==false));
  return el;
}
const number=new Intl.NumberFormat('es',{maximumFractionDigits:3,useGrouping:false});
const gb=b=>number.format((b||0)/1e9)+' GB';
const when=s=>s?new Date(s*1000).toLocaleString('es',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'Sin conexión registrada';
const duration=p=>p.duration==null?'Sin vencimiento':p.duration+' '+(p.unit==='months'?(p.duration===1?'mes':'meses'):(p.duration===1?'día':'días'));
const quota=p=>p.quota_bytes==null?'Sin límite de GB':gb(p.quota_bytes);
function toBytes(text){
  const m=/^(\d{1,7})(?:[.,](\d{1,9}))?$/.exec(text.trim());if(!m)return null;
  const n=Number(BigInt(m[1])*1000000000n+BigInt((m[2]||'').padEnd(9,'0')));
  return n>=1e6&&n<=1e15?n:null;
}
const REASON={expired:'Venció el plan',exhausted:'Se agotaron los GB',cancelled:'Suscripción cancelada'};
const TABS={resumen:'Resumen',clientes:'Clientes',planes:'Planes',actividad:'Actividad',sistema:'Sistema'};
const state={tab:'resumen',data:null,plans:[],seen:0,query:'',audit:null,diag:null,busy:false,out:false};
const samples=new Map();

async function api(path,method='GET',body){
  let r;
  try{
    r=await fetch('api'+path,{method,credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(90000),
      headers:{'X-GestionVPS':'web',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  }catch{throw new Error('No se pudo conectar con el servidor. Comprueba Internet y vuelve a intentarlo.')}
  if(r.status===401){state.out=true;state.data=null;document.querySelectorAll('dialog').forEach(d=>d.close());render();throw new Error('Tu sesión terminó.')}
  const data=await r.json().catch(()=>null);
  if(!r.ok)throw new Error(typeof data?.detail==='string'?data.detail:r.status===422?'Revisa los datos del formulario.':`El servidor respondió con un error (${r.status}).`);
  return data;
}
/* Same rule as the Android app: traffic seen in 45 s, or the server's 3 minute handshake estimate. */
function track(data){
  const now=performance.now(),ids=new Set(data.clients.map(c=>c.id));
  for(const id of samples.keys())if(!ids.has(id))samples.delete(id);
  for(const c of data.clients){
    const total=c.received_bytes+c.sent_bytes,old=samples.get(c.id);
    const seen=old&&total>old.total?now:old?.seen??null;
    samples.set(c.id,{total,seen});
    c.active=!c.suspended&&(c.active_estimated||(seen!==null&&now-seen<45000));
  }
}
function fail(e){const box=$('#error');box.textContent=e?.message||'';box.hidden=!box.textContent||state.out}
let loading=null;
function refresh(){
  return loading??=(async()=>{
    const [data,plans]=await Promise.all([api('/dashboard'),api('/plans')]);
    track(data);state.data=data;state.plans=plans;state.seen=Date.now();state.out=false;render();
  })().finally(()=>loading=null);
}
const stale=()=>Date.now()-state.seen>30000;
function clock(){
  const pill=$('#fresh'),old=!state.data||stale();
  pill.textContent=state.out?'Sin sesión':!state.data?'Conectando…':old?'Sin actualizar':'Actualizado';
  pill.className='pill '+(old?'old':'on');
}
async function poll(){
  if(!document.hidden&&!state.out&&!state.busy)try{await refresh();if(state.pollFailed){state.pollFailed=false;fail()}}catch(e){state.pollFailed=true;fail(e);if(state.data&&stale())render()}
  clock();setTimeout(poll,5000);
}

/* Dialogs */
function modal(title,subtitle,body,buttons,onsubmit){
  const note=h('p',{class:'bad',role:'alert',hidden:true});
  const dialog=h('dialog',{'aria-label':title},h('form',{},
    h('header',{},h('h2',{},title),subtitle&&h('p',{class:'muted'},subtitle)),
    h('div',{class:'body'},body,note),
    h('footer',{},h('button',{type:'button',class:'btn',onclick:()=>dialog.close()},buttons?'Cancelar':'Cerrar'),buttons)));
  dialog.querySelector('form').addEventListener('submit',async e=>{
    e.preventDefault();if(state.busy||!onsubmit)return;
    let next;state.busy=true;note.hidden=true;const all=[...dialog.querySelectorAll('button')].filter(b=>!b.disabled);all.forEach(b=>b.disabled=true);
    try{next=await onsubmit();dialog.close();await refresh().catch(fail)}
    catch(err){note.textContent=err.message;note.hidden=false}
    finally{state.busy=false;all.forEach(b=>b.disabled=false)}
    if(typeof next==='function')next();
  });
  dialog.addEventListener('close',()=>dialog.remove());
  document.body.append(dialog);dialog.showModal();return dialog;
}
const submit=(text,danger)=>h('button',{type:'submit',class:'btn '+(danger?'danger':'main')},text);
const field=(text,input)=>h('label',{},text,input);
async function open(fn){if(state.busy)return;state.busy=true;fail();try{await fn()}catch(e){fail(e)}finally{state.busy=false}}
const planOptions=first=>[h('option',{value:''},first),...state.plans.map(p=>h('option',{value:p.id},`${p.name} · ${duration(p)} · ${quota(p)}`))];

function clientForm(c){
  const name=h('input',{maxlength:64,required:true,autocomplete:'off',value:c?.name||''});
  const down=h('input',{type:'number',min:1,max:1000,step:1,required:true,inputmode:'numeric',value:c?.download_mbps||2});
  const up=h('input',{type:'number',min:1,max:1000,step:1,required:true,inputmode:'numeric',value:c?.upload_mbps||1});
  const plan=!c&&h('select',{},planOptions('Sin plan · acceso sin cuota'));
  modal(c?'Editar cliente':'Nuevo cliente',c?c.name:'La IP, las claves y el archivo se crean automáticamente.',
    [field('Nombre o usuario',name),h('div',{class:'two'},field('Bajada (Mbps)',down),field('Subida (Mbps)',up)),plan&&field('Plan',plan)],
    submit(c?'Guardar cambios':'Crear cliente'),async()=>{
      const body={name:name.value.trim(),download_mbps:Number(down.value),upload_mbps:Number(up.value)};
      if(plan&&plan.value)body.plan_id=plan.value;
      const r=await api(c?'/clients/'+c.id:'/clients',c?'PUT':'POST',body);
      if(!c)return ()=>open(()=>profile(r.id));
    });
}
async function profile(id){
  const p=await api(`/clients/${id}/profile`);
  const code=qrcode(0,'M');code.addData(p.config);code.make();
  const n=code.getModuleCount(),scale=6,size=(n+8)*scale,canvas=h('canvas',{class:'qr',width:size,height:size,role:'img','aria-label':'Código QR del perfil'}),g=canvas.getContext('2d');
  g.fillStyle='#fff';g.fillRect(0,0,size,size);g.fillStyle='#000';
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(code.isDark(y,x))g.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
  const file=(p.name.normalize('NFD').replace(/\p{M}/gu,'').replace(/[^a-zA-Z0-9_-]/g,'_').replace(/_+/g,'_').slice(0,48)||'cliente')+'.conf';
  modal(p.name,'Perfil WireGuard',[canvas,
    h('button',{type:'button',class:'btn main',onclick:()=>{
      const url=URL.createObjectURL(new Blob([p.config],{type:'application/octet-stream'}));
      h('a',{href:url,download:file}).click();setTimeout(()=>URL.revokeObjectURL(url),10000);
    }},'Descargar '+file),
    h('p',{class:'muted'},'El QR y el archivo contienen la clave privada del cliente. Entrégalos solo a su propietario.')]);
}
const CONFIRM={
  suspend:['Suspender','El cliente perderá el acceso a la VPN hasta que lo reactives.'],
  activate:['Reactivar','El cliente podrá volver a conectarse con su perfil.'],
  rotate:['Renovar claves','El perfil anterior dejará de funcionar. Tendrás que entregar el archivo o QR nuevo.'],
  delete:['Eliminar','Se cortará el acceso y se borrará el perfil del servidor. El historial se conserva.']};
function confirm(c,op){
  const [verb,text]=CONFIRM[op];
  modal(`${verb} · ${c.name}`,null,h('p',{},text),submit(verb,op==='delete'),async()=>{
    await api(`/clients/${c.id}`+(op==='delete'?'':'/'+op),op==='delete'?'DELETE':'POST');
    if(op==='rotate'&&!c.suspended)return ()=>open(()=>profile(c.id));
  });
}
function traffic(c){return open(async()=>{
  const days=await api(`/clients/${c.id}/traffic`);
  modal('Historial de tráfico',c.name,table(['Día (UTC)','Bajada','Subida'],days.map(d=>[d.day,gb(d.sent_bytes),gb(d.received_bytes)]),'Todavía no hay tráfico registrado.'));
})}
function menu(c){
  const go=(text,fn,danger)=>h('button',{type:'button',class:'btn'+(danger?' danger':''),onclick:()=>{box.close();fn()}},text);
  const box=modal(c.name,c.ip,h('div',{class:'actions'},
    go('Editar nombre y velocidad',()=>clientForm(c)),go('Plan, recargas y renovaciones',()=>subscription(c)),go('Historial de tráfico',()=>traffic(c)),
    c.manually_suspended||!c.suspended?go(c.manually_suspended?'Reactivar':'Suspender',()=>confirm(c,c.manually_suspended?'activate':'suspend')):null,
    c.profile_available&&go('Renovar claves',()=>confirm(c,'rotate')),go('Eliminar',()=>confirm(c,'delete'),true),
    h('p',{class:'muted'},'Última conexión: '+when(c.last_handshake))));
}
const OPS={assign:'Contratar',topup:'Añadir GB',change:'Cambiar plan',renew:'Renovar',cancel:'Cancelar suscripción'};
const HELP={assign:'Empieza un calendario nuevo desde este momento.',
  topup:'Se suma al saldo sin cambiar el vencimiento. Si ya venció, también debes renovar.',
  change:'Sustituye el saldo por los GB del plan elegido y mantiene la fecha de facturación. Si ya venció, renueva después.',
  renew:'Repone los GB contratados, sin las recargas, hasta la próxima fecha de facturación. Solo disponible tras el vencimiento, o en cualquier momento si el plan es solo de datos.',
  cancel:'Suspende el acceso y cierra la suscripción. Conserva el perfil y el historial.'};
function subscription(c){
  const s=c.subscription,fresh=!s||s.cancelled;
  const mode=h('select',{},(fresh?['assign']:['topup','change','renew','cancel']).filter(k=>k!=='topup'||s.quota_bytes!=null).map(k=>h('option',{value:k},OPS[k])));
  const plan=h('select',{},planOptions('Seleccionar plan')),amount=h('input',{inputmode:'decimal',placeholder:'Ejemplo: 2 o 2,5',autocomplete:'off'});
  const planBox=field('Plan',plan),amountBox=field('GB adicionales',amount),help=h('p',{class:'muted'}),history=h('div'),send=submit('Aplicar');
  const sync=()=>{const m=mode.value;planBox.hidden=!['assign','change'].includes(m);amountBox.hidden=m!=='topup';plan.required=!planBox.hidden;amount.required=!amountBox.hidden;help.textContent=HELP[m];send.textContent=m==='cancel'?'Confirmar cancelación':'Aplicar'};
  mode.addEventListener('change',sync);sync();
  const more=h('button',{type:'button',class:'btn',onclick:async()=>{
    try{const rows=await api(`/clients/${c.id}/subscription-history`);
      history.replaceChildren(table(['Fecha','Operación','Detalle'],rows.map(r=>{let d={};try{d=JSON.parse(r.details)}catch{}return [when(r.ts),OPS[r.operation]||r.operation,d.added_bytes?'+'+gb(d.added_bytes):d.plan||'—']}),'Sin operaciones de plan.'))
    }catch(e){history.textContent=e.message}}},'Ver historial del plan');
  modal('Plan y saldo',c.name,[summary(s),c.manually_suspended&&h('p',{class:'bad'},'También está suspendido manualmente. Después de ajustar el plan debes reactivarlo.'),
    field('¿Qué necesitas hacer?',mode),planBox,amountBox,help,more,history],send,async()=>{
      const body={operation:mode.value};
      if(!planBox.hidden)body.plan_id=plan.value;
      if(!amountBox.hidden){body.bytes=toBytes(amount.value);if(!body.bytes)throw new Error('Escribe los GB, por ejemplo 2 o 2,5.')}
      await api(`/clients/${c.id}/subscription`,'PUT',body);
    });
}
function planForm(p){
  const name=h('input',{maxlength:64,required:true,autocomplete:'off',value:p?.name||''});
  const time=h('input',{type:'number',min:1,max:3650,step:1,inputmode:'numeric',placeholder:'Sin vencimiento',value:p?.duration??''});
  const unit=h('select',{},[['days','Días'],['months','Meses']].map(([v,t])=>h('option',{value:v,selected:(p?.unit||'months')===v},t)));
  const data=h('input',{inputmode:'decimal',placeholder:'Sin límite de GB',autocomplete:'off',value:p?.quota_bytes!=null?number.format(p.quota_bytes/1e9):''});
  modal(p?'Editar plan':'Nuevo plan','Bajada y subida cuentan juntas.',[field('Nombre',name),h('div',{class:'two'},field('Duración',time),field('Unidad',unit)),field('GB incluidos',data),
    h('p',{class:'muted'},p?'El cambio se aplica a nuevas contrataciones. Las actuales conservan sus condiciones.':'Deja vacío lo que no quieras limitar.')],
    submit(p?'Guardar plan':'Crear plan'),async()=>{
      const bytes=data.value.trim()?toBytes(data.value):null;
      if(data.value.trim()&&!bytes)throw new Error('Escribe los GB, por ejemplo 50 o 2,5.');
      await api(p?'/plans/'+p.id:'/plans',p?'PUT':'POST',{name:name.value.trim(),duration:time.value?Number(time.value):null,unit:unit.value,quota_bytes:bytes});
    });
}
const archive=p=>modal('Archivar · '+p.name,null,h('p',{},'Dejará de ofrecerse a nuevos clientes. Los contratos actuales se conservan.'),submit('Archivar',true),async()=>{await api('/plans/'+p.id,'DELETE')});

/* Views */
function table(heads,rows,empty){
  if(!rows.length)return h('p',{class:'muted'},empty);
  return h('div',{class:'scroll'},h('table',{},h('thead',{},h('tr',{},heads.map(t=>h('th',{scope:'col'},t)))),h('tbody',{},rows.map(r=>h('tr',{},r.map(v=>h('td',{},String(v))))))));
}
const kpi=(label,value)=>h('div',{class:'card'},h('span',{class:'muted'},label),h('b',{},String(value)));
function summary(s){
  if(!s)return h('p',{class:'muted'},'Sin plan · sin cuota ni vencimiento');
  return h('div',{},h('strong',{},s.name),
    h('p',{},s.quota_bytes==null?`Consumo: ${gb(s.used_bytes)} · sin cuota`:`Disponible: ${gb(s.remaining_bytes)} de ${gb(s.quota_bytes)}`),
    s.quota_bytes!=null&&h('progress',{max:s.quota_bytes,value:s.remaining_bytes,'aria-label':'Saldo disponible'}),
    h('p',{class:'muted'},s.expires?'Vence '+when(s.expires):'Sin vencimiento'),
    s.blocked_reason&&h('p',{class:'bad'},REASON[s.blocked_reason]||s.blocked_reason));
}
function clientRow(c){
  const old=stale(),label=c.suspended?'Suspendido':old?'Sin actualizar':c.active?'Activo ahora':'Inactivo',s=c.subscription;
  const live=()=>state.data?.clients.find(x=>x.id===c.id)||c;
  const act=(key,text,fn,props={})=>h('button',{class:'btn small',type:'button','data-k':key+c.id,'aria-label':`${text} · ${c.name}`,onclick:fn,...props},text);
  const cell=(name,...content)=>h('td',{'data-label':name},...content);
  return h('tr',{},
    h('th',{scope:'row'},h('span',{class:'name'},c.name),h('span',{class:'muted'},c.ip)),
    cell('Estado',h('span',{class:'pill '+(c.suspended?'off':old?'old':c.active?'on':''),title:'Última conexión: '+when(c.last_handshake)},label)),
    cell('Plan',h('span',{class:'line'},s?s.name:'Sin plan'),s?.blocked_reason&&h('span',{class:'line bad'},REASON[s.blocked_reason]||s.blocked_reason)),
    cell('Saldo',s?.quota_bytes!=null?[h('span',{class:'line'},`${gb(s.remaining_bytes)} de ${gb(s.quota_bytes)}`),h('progress',{max:s.quota_bytes,value:s.remaining_bytes,'aria-label':'Saldo disponible'})]:'Sin límite'),
    cell('Vence',s?.expires?new Date(s.expires*1000).toLocaleDateString('es',{day:'2-digit',month:'short',year:'numeric'}):'—'),
    cell('Velocidad',h('span',{class:'line'},`↓ ${c.download_mbps} Mbps`),h('span',{class:'line'},`↑ ${c.upload_mbps} Mbps`)),
    cell('Consumo',h('span',{class:'line'},'↓ '+gb(c.sent_bytes)),h('span',{class:'line'},'↑ '+gb(c.received_bytes))),
    h('td',{class:'acts'},h('div',{},
      act('p','QR',()=>open(()=>profile(c.id)),{disabled:c.suspended||!c.profile_available}),
      act('s','Plan',()=>subscription(live())),act('e','Editar',()=>clientForm(live())),
      act('m','Más',()=>menu(live()),{'aria-label':'Acciones de '+c.name}))));
}
function clientList(){
  const q=state.query.trim().toLowerCase(),list=state.data.clients.filter(c=>c.name.toLowerCase().includes(q)||c.ip.includes(q));
  return list.length?h('div',{class:'card listbox'},h('table',{class:'clients'},h('thead',{},h('tr',{},['Cliente','Estado','Plan','Saldo','Vence','Velocidad','Consumo','Acciones'].map(t=>h('th',{scope:'col'},t)))),h('tbody',{},list.map(clientRow)))):h('div',{class:'card muted'},state.data.clients.length?'Ningún cliente coincide con la búsqueda.':'Todavía no hay clientes. Crea el primero con «Nuevo cliente».');
}
const ACTIONS={create:'Cliente creado',update:'Cliente actualizado',suspend:'Acceso suspendido',activate:'Acceso reactivado',delete:'Cliente eliminado',rotate:'Claves renovadas',export_profile:'Perfil consultado',import_existing:'Configuración importada',subscription:'Suscripción modificada',plan_create:'Plan creado',plan_update:'Plan actualizado',plan_archive:'Plan archivado',plan_blocked:'Suspendido por el plan',plan_restored:'Restaurado por el plan',enforce:'Revisión de planes'};
const views={
  resumen(d){const sum=k=>d.clients.reduce((n,c)=>n+c[k],0);return h('div',{class:'stack'},
    h('div',{class:'kpis'},kpi('Clientes',d.clients.length),kpi('Activos ahora',d.clients.filter(c=>c.active).length),kpi('Suspendidos',d.clients.filter(c=>c.suspended).length),kpi('Bajada total',gb(sum('sent_bytes'))),kpi('Subida total',gb(sum('received_bytes')))),
    d.alerts.map(a=>h('p',{class:'card alert'},a.message)),
    h('section',{class:'card'},h('h2',{},'Consumo diario'),table(['Día (UTC)','Bajada','Subida'],d.history.map(x=>[x.day,gb(x.sent_bytes),gb(x.received_bytes)]),'Aparecerá con las primeras muestras de tráfico.')))},
  clientes(){const list=h('div',{id:'list'},clientList());return h('div',{class:'stack'},
    h('div',{class:'row'},h('input',{class:'grow',type:'search',placeholder:'Buscar por nombre o IP','aria-label':'Buscar por nombre o IP',value:state.query,oninput:e=>{state.query=e.target.value;$('#list').replaceChildren(clientList())}}),
      h('button',{class:'btn main',type:'button',onclick:()=>clientForm()},'Nuevo cliente')),list)},
  planes(){return h('div',{class:'stack'},h('div',{class:'row'},h('p',{class:'muted grow'},'Editar un plan solo afecta a nuevas contrataciones.'),h('button',{class:'btn main',type:'button',onclick:()=>planForm()},'Nuevo plan')),
    state.plans.length?h('div',{class:'grid'},state.plans.map(p=>h('article',{class:'card stack'},h('div',{},h('h3',{},p.name),h('p',{class:'muted'},duration(p)+' · '+quota(p))),
      h('div',{class:'row'},h('button',{class:'btn',type:'button','data-k':'e'+p.id,onclick:()=>planForm(p)},'Editar'),h('button',{class:'btn',type:'button','data-k':'a'+p.id,onclick:()=>archive(p)},'Archivar'))))):h('div',{class:'card muted'},'Todavía no hay planes.'))},
  actividad(d){const names=new Map(d.clients.map(c=>[c.id,c.name]));return h('section',{class:'card'},h('h2',{},'Últimas operaciones'),
    state.audit?table(['Fecha','Acción','Cliente'],state.audit.map(a=>[when(a.ts),ACTIONS[a.action]||a.action,a.client_id?names.get(a.client_id)||'Eliminado':'—']),'Sin operaciones.'):h('p',{class:'muted'},'Cargando…'))},
  sistema(d){return h('div',{class:'stack'},h('div',{class:'kpis'},kpi('Tiempo encendido',Math.floor(d.uptime_seconds/3600)+' h'),kpi('Carga media',d.load.toFixed(2))),
    h('section',{class:'card'},h('h2',{},'Servicios'),table(['Servicio','Estado'],Object.entries(d.services).map(([k,v])=>[k,v==='active'?'Activo':v]),'Sin servicios.')),
    h('section',{class:'card'},h('h2',{},'Diagnóstico'),state.diag?Object.entries(state.diag).map(([k,v])=>h('div',{},h('p',{class:'muted'},{download:'Bajada',upload:'Subida',forwarding:'Reenvío IP'}[k]||k),h('pre',{},v))):h('p',{class:'muted'},'Cargando…')))}
};
function render(){
  clock();
  document.querySelectorAll('#tabs button').forEach(b=>b.dataset.tab===state.tab?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
  const view=$('#view');
  if(state.out){$('#error').hidden=true;view.replaceChildren(h('div',{class:'card stack'},h('h2',{},'Entra en RED JSUS'),h('p',{},'GestiónVPS usa la sesión de tu panel.'),h('a',{class:'btn main',href:'/control/',target:'_top',style:'justify-self:start;text-decoration:none'},'Iniciar sesión')));return}
  if(!state.data){view.replaceChildren(h('p',{class:'muted'},'Conectando con el servidor…'));return}
  $('#server').textContent='Servidor '+state.data.server;
  const key=document.activeElement?.dataset?.k;
  if(state.tab==='clientes'&&$('#list'))$('#list').replaceChildren(clientList()); // keeps the search box focused
  else view.replaceChildren(views[state.tab](state.data));
  if(key)view.querySelector(`[data-k="${CSS.escape(key)}"]`)?.focus({preventScroll:true});
}
function load(){
  if(state.out)return;
  const [key,path]={actividad:['audit','/audit'],sistema:['diag','/diagnostics']}[state.tab]||[];
  if(key)api(path).then(v=>{state[key]=v;render()}).catch(fail);
}
function select(tab){state.tab=Object.hasOwn(TABS,tab)?tab:'resumen';fail();$('#view').replaceChildren();render();load()}
$('#tabs').append(...Object.entries(TABS).map(([k,t])=>h('button',{type:'button','data-tab':k,onclick:()=>{history.replaceState(null,'','#'+k);select(k)}},t)));
$('#reload').addEventListener('click',()=>{state.out=false;open(async()=>{await refresh();load()})});
addEventListener('hashchange',()=>select(location.hash.slice(1)));
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!state.out)refresh().catch(fail)});
select(location.hash.slice(1));poll();
if('serviceWorker' in navigator&&window===top)navigator.serviceWorker.register('sw.js').catch(()=>{});
