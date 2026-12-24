/* Import stock from Excel (.xlsx) or CSV. No libraries, so it works offline. */
async function unzip(buffer){
  const view=new DataView(buffer),bytes=new Uint8Array(buffer),text=new TextDecoder(),files={};
  let end=buffer.byteLength-22;
  while(end>=0&&view.getUint32(end,true)!==0x06054b50)end--;
  if(end<0)throw new Error('This is not an .xlsx file. Save it in Excel as .xlsx or CSV.');
  let at=view.getUint32(end+16,true);
  for(let n=view.getUint16(end+10,true);n>0;n--){
    const method=view.getUint16(at+10,true),size=view.getUint32(at+20,true),nameLength=view.getUint16(at+28,true),local=view.getUint32(at+42,true);
    const name=text.decode(bytes.subarray(at+46,at+46+nameLength));
    const start=local+30+view.getUint16(local+26,true)+view.getUint16(local+28,true);
    files[name]=async()=>{const data=bytes.slice(start,start+size);return method===0?text.decode(data):new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()};
    at+=46+nameLength+view.getUint16(at+30,true)+view.getUint16(at+32,true);
  }
  return files;
}
async function readXlsx(buffer){
  const files=await unzip(buffer),xml=async name=>new DOMParser().parseFromString(await files[name](),'application/xml');
  const tags=(node,name)=>[...node.getElementsByTagNameNS('*',name)];
  const shared=files['xl/sharedStrings.xml']?tags(await xml('xl/sharedStrings.xml'),'si').map(si=>tags(si,'t').map(t=>t.textContent).join('')):[];
  const sheet=Object.keys(files).filter(n=>/^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a,b)=>parseInt(a.match(/\d+/))-parseInt(b.match(/\d+/)))[0];
  if(!sheet)throw new Error('No worksheet was found in this file.');
  return tags(await xml(sheet),'row').map(row=>{
    const cells=[];
    tags(row,'c').forEach((c,i)=>{
      const letters=c.getAttribute('r')?.match(/^[A-Z]+/)?.[0];
      const column=letters?[...letters].reduce((t,ch)=>t*26+ch.charCodeAt(0)-64,0)-1:i;
      const value=tags(c,'v')[0]?.textContent??'';
      cells[column]=c.getAttribute('t')==='s'?shared[Number(value)]:c.getAttribute('t')==='inlineStr'?tags(c,'t').map(t=>t.textContent).join(''):value;
    });
    return cells;
  });
}
function readCsv(text){
  const rows=[[]];let cell='',quoted=false;
  const separator=text.split('\n')[0].includes(';')?';':',';
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quoted){if(ch==='"'&&text[i+1]==='"'){cell+='"';i++}else if(ch==='"')quoted=false;else cell+=ch}
    else if(ch==='"')quoted=true;
    else if(ch===separator){rows.at(-1).push(cell);cell=''}
    else if(ch==='\n'){rows.at(-1).push(cell);cell='';rows.push([])}
    else if(ch!=='\r')cell+=ch;
  }
  rows.at(-1).push(cell);
  return rows;
}
const IMPORT_HEADINGS={code:['code','shortcode'],name:['product','productname','name','item','description'],category:['category'],cost:['costusd','cost','costprice'],price:['sellusd','sell','price','sellingprice'],stock:['stock','qty','quantity'],unit:['unit'],lowStock:['lowstockalert','lowstock','reorderlevel'],supplier:['supplier']};
function planImport(rows,existing){
  const clean=v=>String(v??'').trim(),key=v=>clean(v).toLowerCase().replace(/[^a-z]/g,'');
  const header=(rows.shift()||[]).map(key),column={};
  for(const [field,names] of Object.entries(IMPORT_HEADINGS))column[field]=header.findIndex(h=>names.includes(h));
  if(column.name<0&&column.code<0)throw new Error('The first row needs headings such as Code, Product, Sell USD and Stock.');
  const used=new Set(existing.map(p=>p.code.toUpperCase())),seen=new Set(),items=[],problems=[];
  rows.forEach((row,index)=>{
    if(!row.some(v=>clean(v)))return;
    const get=field=>column[field]<0?'':clean(row[column[field]]),fail=why=>problems.push(`Row ${index+2}: ${why}`);
    let code=get('code').toUpperCase();
    const name=get('name'),old=existing.find(p=>code?p.code.toUpperCase()===code:p.name.toLowerCase()===name.toLowerCase()),data={};
    for(const field of ['cost','price','stock','lowStock']){
      const raw=get(field).replace(/[$,\s]/g,'');
      if(!raw)continue;
      const number=Number(raw);
      if(!Number.isFinite(number)||number<0)return fail(`${field} is not a valid number.`);
      data[field]=number;
    }
    if(name)data.name=name;
    for(const field of ['unit','supplier'])if(get(field))data[field]=get(field);
    const category=CATEGORIES.slice(1).find(c=>c.toLowerCase()===get('category').toLowerCase());
    if(get('category')&&!category)return fail(`unknown category "${get('category')}".`);
    if(category)data.category=category;
    if(!old){
      if(!name||data.price===undefined)return fail('a new product needs a name and a selling price.');
      if(code&&!/^[A-Z0-9-]{3,6}$/.test(code))return fail('the code must be 3 to 6 letters or numbers.');
      for(let i=1;!code;i++){const next='PRD'+String(i).padStart(2,'0');if(!used.has(next))code=next}
      used.add(code);
    }else code=old.code.toUpperCase();
    const identity=old?old.id:data.name.toLowerCase();
    if(seen.has(identity)||seen.has(code))return fail('this product appears twice.');
    seen.add(identity);seen.add(code);
    items.push({old,code,data});
  });
  return {items,problems};
}
async function applyImport(items,addToStock){
  for(const {old,code,data} of items){
    const at=new Date().toISOString();
    const base=old||{id:uid(),code,category:'Building',cost:0,stock:0,unit:'Piece',lowStock:5,supplier:'',image:'',createdAt:at};
    const stock=data.stock===undefined?base.stock:addToStock?base.stock+data.stock:data.stock;
    const product={...base,...data,stock,active:true,updatedAt:at};
    await setAndQueue('products',product,old?'stock-add':'product-create');
    if(stock!==base.stock)await logStock(product,stock-base.stock,'Excel import');
  }
}
async function previewImport(file){
  try{
    const rows=/\.csv$/i.test(file.name)?readCsv((await file.text()).replace(/^\ufeff/,'')):await readXlsx(await file.arrayBuffer());
    const {items,problems}=planImport(rows,await all('products')),added=items.filter(i=>!i.old).length;
    openModal('Check before importing',`<p><b>${added}</b> new products, <b>${items.length-added}</b> to update.</p>${problems.length?`<p><b>${problems.length} rows will be skipped:</b></p><p>${problems.slice(0,8).map(esc).join('<br>')}</p>`:''}<div class="field"><label>For products already in the till, the quantity in the file should</label><select id="import-mode"><option value="add">be added to current stock (new delivery)</option><option value="set">replace current stock (stock count)</option></select></div><button class="button primary" id="confirm-import" style="margin-top:12px" ${items.length?'':'disabled'}>Import</button>`);
    $$('#modal-root [data-modal-close]').forEach(b=>b.onclick=closeModal);
    $('#confirm-import').onclick=async e=>{
      e.target.disabled=true;
      await applyImport(items,$('#import-mode').value==='add');
      closeModal();await reloadCache();await renderApp();toast(`${items.length} products imported.`);
    };
  }catch(error){toast(error.message,'error')}
}
new MutationObserver(()=>{
  const actions=$('#view .view-actions');
  if(activeView!=='products'||!actions||$('#import-stock'))return;
  const button=document.createElement('button');button.className='button';button.id='import-stock';button.textContent='Import from Excel';
  const input=document.createElement('input');input.type='file';input.accept='.xlsx,.csv';input.hidden=true;
  button.onclick=()=>input.click();
  input.onchange=()=>{if(input.files[0])previewImport(input.files[0]);input.value=''};
  actions.prepend(button,input);
}).observe($('#view'),{childList:true});
