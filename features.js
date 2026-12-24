/* Sync status, install button, credit customers and returns. Loaded after app.js. */
let refundCache=[],paymentCache=[];

const round2=n=>Math.round(Number(n||0)*100)/100;
const rateOf=s=>s.currency==='ZiG'?Number(s.exchangeRate||30):s.currency==='ZAR'?Number(s.randRate||18):1;

/* Returns are taken off dashboard and report figures (on the day of the original sale). */
const baseReloadCache=reloadCache;
reloadCache=async function(){
  await baseReloadCache();
  [refundCache,paymentCache]=await Promise.all([all('refunds'),all('creditPayments')]);
  salesCache=salesCache.map(sale=>{
    const back=refundCache.filter(r=>r.saleId===sale.id);
    if(!back.length)return sale;
    const usd=back.reduce((t,r)=>t+r.totalUSD,0),cost=back.reduce((t,r)=>t+r.costUSD,0);
    return {...sale,totalBaseUSD:sale.totalBaseUSD-usd,profitBaseUSD:sale.profitBaseUSD-(usd-cost),
      items:sale.items.map(i=>({...i,qty:i.qty-returnedQty(sale.id,i.productId)}))};
  });
};
const returnedQty=(saleId,productId)=>refundCache.filter(r=>r.saleId===saleId).flatMap(r=>r.items).filter(i=>i.productId===productId).reduce((t,i)=>t+i.qty,0);

/* Cash that moved through the drawer outside normal sales. */
function drawerAdjust(session,code){
  const paid=paymentCache.filter(p=>p.sessionId===session.id&&p.method==='Cash'&&code==='USD').reduce((t,p)=>t+p.amountUSD,0);
  const back=refundCache.filter(r=>r.sessionId===session.id&&r.method==='Cash'&&r.currency===code).reduce((t,r)=>t+r.total,0);
  return paid-back;
}

/* ---- Returns (admin, from a receipt) ---- */
const baseShowSaleDetails=showSaleDetails;
showSaleDetails=async function(id){
  await baseShowSaleDetails(id);
  if(sessionUser.role!=='ADMIN')return;
  const button=document.createElement('button');button.className='button';button.textContent='Return items';
  button.onclick=()=>showReturnForm(id);
  $('#modal-root .view-actions')?.append(button);
};
async function showReturnForm(id){
  const sale=await one('sales',id);
  const rows=sale.items.map(i=>{const left=i.qty-returnedQty(id,i.productId);return `<div class="field"><label>${esc(i.name)} (up to ${left})</label><input type="number" min="0" max="${left}" step="any" value="0" data-return="${esc(i.productId)}"></div>`}).join('');
  openModal(`Return · ${sale.receiptNo}`,`<form id="return-form">${rows}<div class="field"><label>Reason</label><input name="reason" required></div><button class="button primary" style="margin-top:12px">Return and refund</button></form>`);
  $$('#modal-root [data-modal-close]').forEach(b=>b.onclick=closeModal);
  $('#return-form').onsubmit=e=>{e.preventDefault();saveReturn(sale,e.target)};
}
async function saveReturn(sale,form){
  if(form.dataset.busy)return;
  const items=[];
  for(const input of form.querySelectorAll('[data-return]')){
    const qty=Number(input.value),line=sale.items.find(i=>i.productId===input.dataset.return);
    if(!(qty>=0)||qty>line.qty-returnedQty(sale.id,line.productId)){toast('Check the return quantities.','error');return}
    if(qty)items.push({...line,qty});
  }
  if(!items.length){toast('Enter at least one quantity.','error');return}
  const share=items.reduce((t,i)=>t+i.sellingUSD*i.qty,0)/sale.subtotalUSD;
  const open=await getOpenSession();
  if(sale.paymentMethod==='Cash'&&!open){toast('Open the till before giving a cash refund.','error');return}
  form.dataset.busy='1';
  const at=new Date().toISOString();
  const refund={id:uid(),saleId:sale.id,receiptNo:sale.receiptNo,at,day:localDate(),items,reason:new FormData(form).get('reason'),
    method:sale.paymentMethod,currency:sale.currency,total:round2(sale.total*share),totalUSD:sale.totalBaseUSD*share,
    costUSD:items.reduce((t,i)=>t+i.costUSD*i.qty,0),sessionId:open?.id||null,userName:sessionUser.name};
  await put('refunds',refund);await enqueueSync('refund',refund);
  for(const item of items){
    const product=await one('products',item.productId);
    if(!product)continue;
    const updated={...product,stock:product.stock+item.qty,updatedAt:at};
    await setAndQueue('products',updated,'stock-add');await logStock(updated,item.qty,'Return',sale.receiptNo);
  }
  closeModal();await reloadCache();await renderApp();
  toast(sale.paymentMethod==='Credit / Account'?'Return saved. The customer’s debt is reduced.':`Return saved. Refund ${money(refund.total,refund.currency)} by ${refund.method}.`);
}

/* ---- Credit customers (amounts owed are kept in USD) ---- */
function creditAccounts(){
  const accounts={};
  const entry=name=>accounts[name.trim().toLowerCase()]??={name:name.trim(),phone:'',owed:0,paid:0};
  for(const sale of salesCache.filter(s=>s.paymentMethod==='Credit / Account')){
    const a=entry(sale.customer?.name||'Unnamed');a.phone=sale.customer?.phone||a.phone;a.owed+=sale.totalBaseUSD;
  }
  for(const p of paymentCache)entry(p.customer).paid+=p.amountUSD;
  return Object.values(accounts).sort((a,b)=>(b.owed-b.paid)-(a.owed-a.paid));
}
function creditView(){
  const rows=creditAccounts();
  return `<div class="view-title"><div><h2>Credit customers</h2><p>Who owes the shop, in US dollars.</p></div></div><div class="panel"><div class="table-wrap"><table class="data-table"><thead><tr><th>CUSTOMER</th><th>PHONE</th><th>BOUGHT ON CREDIT</th><th>PAID</th><th>OWES</th><th></th></tr></thead><tbody>${rows.map(a=>`<tr><td>${esc(a.name)}</td><td>${esc(a.phone)}</td><td>${money(a.owed)}</td><td>${money(a.paid)}</td><td><b>${money(a.owed-a.paid)}</b></td><td>${a.owed-a.paid>0.004?`<button class="button small" data-pay="${esc(a.name)}">Record payment</button>`:''}</td></tr>`).join('')||'<tr><td colspan="6">No credit sales yet.</td></tr>'}</tbody></table></div></div>`;
}
async function recordPayment(name){
  const account=creditAccounts().find(a=>a.name===name),due=round2(account.owed-account.paid);
  const raw=prompt(`${name} owes ${money(due)}. Amount paid now (USD):`);
  if(raw===null)return;
  const amountUSD=round2(raw);
  if(!(amountUSD>0)||amountUSD>due){toast('Enter an amount up to what is owed.','error');return}
  const method=confirm('Press OK if paid in CASH, or Cancel for EcoCash / other.')?'Cash':'Other';
  const open=await getOpenSession();
  if(method==='Cash'&&!open){toast('Open the till before taking cash.','error');return}
  const payment={id:uid(),customer:name,amountUSD,method,at:new Date().toISOString(),day:localDate(),sessionId:open?.id||null,userName:sessionUser.name};
  await put('creditPayments',payment);await enqueueSync('creditPayment',payment);
  await reloadCache();await renderApp();toast('Payment recorded.');
}

/* ---- Sync status ---- */
syncPending=async function(){
  const endpoint=window.POS_SYNC_URL;
  if(syncInFlight||!sessionUser||!navigator.onLine||!endpoint){refreshNetworkStatus();return}
  const key=deviceKey();
  if(!key)return;
  syncInFlight=true;
  try{
    await queueExisting();
    const queue=await all('syncQueue'),newTypes=['refund','creditPayment'];
    /* New record types go separately, so a server that cannot take them yet never blocks sales. */
    let failed='';
    for(const batch of [queue.filter(o=>!newTypes.includes(o.type)),queue.filter(o=>newTypes.includes(o.type))]){
      if(!batch.length)continue;
      try{
        const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','x-device-key':key},body:JSON.stringify({deviceId:await deviceId(),operations:batch}),signal:AbortSignal.timeout(20000)});
        if(res.status===401){localStorage.removeItem('swy-device-key');throw new Error('The device key was rejected.')}
        if(!res.ok)throw new Error(`The server answered with error ${res.status}.`);
        const ids=new Set((await res.json()).acknowledged||[]);
        for(const op of batch)if(ids.has(op.id))await del('syncQueue',op.id);
        if(batch.some(op=>!ids.has(op.id)))failed='The server has not accepted some records.';
      }catch(error){failed=error.message}
    }
    localStorage.setItem('swy-sync-error',failed);
    if(!failed)localStorage.setItem('swy-last-sync',new Date().toISOString());
  }finally{syncInFlight=false;refreshNetworkStatus();if(activeView==='sync')renderApp()}
};
async function syncView(){
  const waiting=await all('syncQueue'),last=localStorage.getItem('swy-last-sync'),error=localStorage.getItem('swy-sync-error');
  return `<div class="view-title"><div><h2>Sync status</h2><p>Sales are saved on this device first, then sent online.</p></div></div><div class="panel" style="max-width:520px"><h3>${waiting.length?`${waiting.length} records waiting to be sent`:'Nothing is waiting'}</h3><p>Internet: <b>${navigator.onLine?'Connected':'Offline'}</b></p><p>Last successful sync: <b>${last?dateLabel(last):'Not yet'}</b></p>${error?`<p>Last problem: <b>${esc(error)}</b></p>`:''}<button class="button primary" id="sync-now">Sync now</button></div>`;
}

/* ---- Install as an app ---- */
addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;addInstallButton()});
addEventListener('appinstalled',()=>{installPrompt=null;$('#install-app')?.remove()});
function addInstallButton(){
  if(!installPrompt||$('#install-app')||!$('.side-bottom'))return;
  const b=document.createElement('button');b.id='install-app';b.className='nav-link';b.innerHTML='<span class="nav-icon">⇩</span><span>Install app</span>';
  b.onclick=async()=>{const p=installPrompt;installPrompt=null;b.remove();await p.prompt()};
  $('.side-bottom').prepend(b);
}

/* ---- Menu entries and screens ---- */
const baseNavItems=navItems;
navItems=function(){
  const items=baseNavItems();
  if(sessionUser.role==='ADMIN')items.push(['credit','◎','Credit customers','ADMIN']);
  items.push(['sync','⇅','Sync status','ALL']);
  return items;
};
const baseNavigate=navigate;
navigate=async function(v){if(v!=='sync')return baseNavigate(v);activeView=v;await renderApp()};
const baseRenderApp=renderApp;
renderApp=async function(){
  await baseRenderApp();
  if(!sessionUser)return;
  if(activeView==='sync')$('#view').innerHTML=await syncView();
  if(activeView==='credit'&&sessionUser.role==='ADMIN')$('#view').innerHTML=creditView();
  if(activeView==='sync'||activeView==='credit'){const h=$('#topbar h1');if(h)h.textContent=activeView==='sync'?'Sync status':'Credit customers'}
  addInstallButton();
};
document.addEventListener('click',async e=>{
  const pay=e.target.closest('[data-pay]');
  if(pay)await recordPayment(pay.dataset.pay);
  if(e.target.closest('#sync-now')){keyAsked=false;await syncPending()}
});
