import { terminalReady } from '/sandbox/js/terminal-shell.js';
import { data } from '/js/data.js';
import { createAssets } from '/js/assets.js';
import { avatar, portrait, useAssets } from '/sandbox/js/asset-urls.js';
import { loadOperatorLibrary, PROFESSIONS } from '/sandbox/js/operator-library.js';
import { AVAILABLE_IDS, canonicalOperatorId } from '/sandbox/js/roster.js';
import { DEFAULT_BALANCE_NAME, readBalancePages, saveBalancePage } from '/sandbox/js/balance-pages.js';
import { readBalance, describeOperator, balanceEdits, validField } from '/sandbox/js/operator-balance.js';

const $ = id => document.getElementById(id);
const form=$('balance-form'), operator=$('operator'), find=$('operator-search'), fields=$('balance-fields');
const findRarity=$('operator-rarity'), findProfession=$('operator-profession');
const tabs=$('balance-tabs'), status=$('balance-status'), reset=$('balance-reset'), save=form.querySelector('[type="submit"]');
const labels={ basic:'基础与范围', skills:'技能', trait:'特性', talents:'天赋', modules:'模组', summons:'召唤物', engine:'战斗参数' };
const pageSelect=$('balance-page'), pageName=$('balance-page-name'), copy=$('balance-copy');
const rosterDialog=$('balance-roster'), rosterFind=$('balance-roster-search'), rosterPicked=$('balance-roster-picked');
const rosterRarity=$('balance-roster-rarity'), rosterProfession=$('balance-roster-profession');
const copyDialog=$('balance-copy-dialog'), copyName=$('balance-copy-name'), copyStatus=$('balance-copy-status');
const workspaces=new Map();
let pages=[], legacyPage=null, page, pendingRoster;
let records={}, tokens={}, ids=[], selected='', tab='skills', preferredTab='skills', loadout='';
let drafts, invalid, stored;

function workspace(source) {
  return { id:source.id, name:source.name, roster:new Set(source.roster),
    overrides:source.overrides ?? {}, drafts:new Map(), invalid:new Map() };
}

function pageOptions() {
  const available=legacyPage && !pages.some(entry=>entry.id===legacyPage.id) ? [...pages,legacyPage] : pages;
  pageSelect.replaceChildren(new Option(DEFAULT_BALANCE_NAME,''),
    ...available.map(entry=>new Option(entry.name,entry.id)));
  if(workspaces.has('draft'))pageSelect.add(new Option('未保存的新页','draft'));
  pageSelect.value=page?.id || '';
}

function choosePage(id) {
  if(!workspaces.has(id)){
    const source=pages.find(entry=>entry.id===id) || (id===legacyPage?.id ? legacyPage : null);
    if(source)workspaces.set(id,workspace(source));
  }
  page=workspaces.get(id) || null;
  drafts=page?.drafts ?? new Map(); invalid=page?.invalid ?? new Map(); stored=page?.overrides ?? {};
  pageOptions();
  $('balance-page-details').hidden=!page;
  pageName.value=page?.name || '';
  rosterSummary();
  find.value='';
  findRarity.value=''; findProfession.value='';
  filter();
}

function rosterSummary() {
  $('balance-roster-open').textContent='选择干员 · '+(page?.roster.size ?? 0)+' 名';
}

function matches(id,query,rarity,profession) {
  const record=records[id];
  return (!rarity || Number(record.rarity)===rarity)
    && (!profession || record.profession===profession)
    && [record.name,id,record.charId].join(' ').toLowerCase().includes(query);
}

function rosterCount() {
  $('balance-roster-count').textContent='已选 '+pendingRoster.size+' 名';
}

function renderRoster() {
  const query=rosterFind.value.trim().toLowerCase();
  const rarity=Number(rosterRarity.value), profession=rosterProfession.value;
  const options=ids.filter(id=>
    matches(id,query,rarity,profession) &&
    (!rosterPicked.checked || pendingRoster.has(id)));
  const grid=$('balance-roster-list');
  const focused=grid.contains(document.activeElement) ? document.activeElement.value : '';
  const scrollTop=grid.scrollTop;
  const cards=options.map(id=>{
    const record=records[id];
    const box=document.createElement('input');
    box.type='checkbox'; box.value=id; box.checked=pendingRoster.has(id);
    box.onchange=()=>{
      if(box.checked)pendingRoster.add(id);
      else pendingRoster.delete(id);
      if(rosterPicked.checked)renderRoster();
      else rosterCount();
    };
    const label=document.createElement('label');
    label.className='operator-roster-card'; label.title=record.name;
    const image=document.createElement('img');
    image.alt=''; image.loading='lazy'; image.decoding='async';
    image.src=portrait(record.charId);
    image.onerror=()=>{image.onerror=null;image.src=avatar(record.charId);};
    const name=document.createElement('span');
    name.textContent=record.name;
    label.append(box,image,name);
    return label;
  });
  grid.replaceChildren(...cards);
  if(!cards.length){
    const empty=document.createElement('p');
    empty.className='workspace-note';
    empty.textContent='没有匹配的干员';
    grid.append(empty);
  }
  grid.scrollTop=focused ? scrollTop : 0;
  if(focused)(cards.find(card=>card.firstElementChild.value===focused)?.firstElementChild || rosterPicked).focus();
  rosterCount();
}

function openRoster() {
  pendingRoster=new Set(page.roster);
  rosterFind.value=''; rosterPicked.checked=false;
  rosterRarity.value=''; rosterProfession.value='';
  renderRoster();
  rosterDialog.showModal();
  rosterFind.focus();
}

function legacyBalancePage() {
  const overrides={};
  for(const [oldId,value] of Object.entries(readBalance())){
    const id=canonicalOperatorId(oldId);
    if(!ids.includes(id))continue;
    const edits=balanceEdits(records[id],tokens,value);
    if(edits.length)overrides[id]={changes:Object.fromEntries(edits.map(f=>[f.key,f.edited]))};
  }
  return Object.keys(overrides).length ? { id:'legacy', name:'旧版修改', roster:Object.keys(overrides), overrides } : null;
}

function draft() {
  if(!drafts.has(selected)){
    const edits=balanceEdits(records[selected],tokens,stored[selected]);
    drafts.set(selected,Object.fromEntries(edits.map(f=>[f.key,f.edited])));
  }
  return drafts.get(selected);
}

function recordEdit(field,value) {
  const changes=draft();
  if(JSON.stringify(value)===JSON.stringify(field.value)) delete changes[field.key];
  else changes[field.key]=value;
  invalid.delete(selected+'|'+field.key);
  reset.disabled=!stored[selected]&&!Object.keys(changes).length;
  status.textContent='有未保存的修改';
}

function rangeEditor(field,value,label) {
  const input=document.createElement('textarea');
  input.rows=2;
  input.placeholder='[[0,0],[0,1]]';
  input.value=value===null?'':JSON.stringify(value);
  label.append(input);
  const hint=document.createElement('small'); hint.textContent='以自身为原点，坐标为 [行, 列]'; label.append(hint);
  const grid=document.createElement('div'); grid.className='operator-range';
  const render=()=>{
    grid.replaceChildren();
    const parsed=read();
    if(!validField(field,parsed))return;
    const points=parsed || [];
    const cells=new Set(points.map(p=>p.join(',')));
    for(let row=3;row>=-3;row--)for(let col=-3;col<=3;col++){
      const cell=document.createElement('button');
      const k=row+','+col;
      cell.type='button';cell.className=k==='0,0'?'range-origin':'';
      if(cells.has(k))cell.classList.add('is-in-range');
      cell.setAttribute('aria-label','范围格 '+k);
      cell.setAttribute('aria-pressed',String(cells.has(k)));
      cell.onclick=()=>{
        const next=cells.has(k)?points.filter(p=>p.join(',')!==k):[...points,[row,col]];
        input.value=JSON.stringify(next);update();grid.querySelector('[aria-label="范围格 '+k+'"]')?.focus();
      };
      grid.append(cell);
    }
  };
  function read() {
    try { return input.value.trim()?JSON.parse(input.value):null; } catch { return undefined; }
  }
  function update() {
    const next=read(), key=selected+'|'+field.key;
    if(validField(field,next))recordEdit(field,next);
    else { invalid.set(key,input.value);status.textContent='范围格式无效'; }
    input.setAttribute('aria-invalid',String(!validField(field,next)));
    render();
  }
  input.addEventListener('input',update);
  const bad=invalid.get(selected+'|'+field.key);
  if(bad!==undefined){input.value=bad;input.setAttribute('aria-invalid','true');}
  render();
  const wrapper=document.createElement('div');wrapper.className='operator-range-field';
  wrapper.append(label,grid);
  return wrapper;
}

function control(field) {
  const changes=draft(), value=Object.hasOwn(changes,field.key)?changes[field.key]:field.value;
  const label=document.createElement('label'); label.append(field.label);
  if(field.type==='range')return rangeEditor(field,value,label);
  const input=document.createElement(field.type==='select'?'select':field.type==='textarea'?'textarea':'input');
  if(field.type==='select'){
    const values=Object.entries(field.options);
    if(!Object.hasOwn(field.options,value))values.unshift([value,value]);
    input.replaceChildren(...values.map(([k,v])=>new Option(v,k)));
  }else if(field.type==='textarea'){
    input.rows=3;label.className='operator-wide';
  }else if(field.type==='checkbox'){
    input.type='checkbox';input.checked=value;label.className='operator-toggle';
  }else if(field.type==='number'){
    Object.assign(input,{type:'number',min:field.min,max:field.max,step:field.step});
  }else input.maxLength=160;
  if(field.type!=='checkbox')input.value=value??'';
  const bad=invalid.get(selected+'|'+field.key);
  if(bad!==undefined){input.value=bad;input.setAttribute('aria-invalid','true');}
  input.addEventListener('input',()=>{
    const next=field.type==='checkbox'?input.checked:field.type==='number'?input.valueAsNumber:input.value;
    const valid=validField(field,next);
    input.setAttribute('aria-invalid',String(!valid));
    if(valid)recordEdit(field,next);
    else{invalid.set(selected+'|'+field.key,input.value);status.textContent='请检查标出的数值范围';}
  });
  label.append(input);
  if(field.code)input.title=field.code;
  if(field.type==='number'){
    const original=document.createElement('small');original.textContent='原值 '+field.value;label.append(original);
  }
  return label;
}

function render() {
  const record=records[selected];
  fields.replaceChildren();tabs.replaceChildren();
  copy.disabled=save.disabled=!page?.roster.size;
  reset.disabled=true;
  $('operator-name').textContent=record?.name || '干员编辑器';
  $('operator-role').textContent=record ? [record.subProfessionName || PROFESSIONS.find(([k])=>k===record.profession)?.[1], record.status?.level && 'Lv. '+record.status.level].filter(Boolean).join(' · ') : '';
  if(!record){$('operator-portrait').hidden=true;return;}
  const image=$('operator-portrait');
  image.hidden=false;
  image.onerror=()=>{image.onerror=null;image.src=avatar(record.charId);};
  image.src=portrait(record.charId);
  const builds=Object.keys(record.aueDefinitions||{});
  if(!builds.includes(loadout))loadout=(record.module?.id||'none')+':'+(record.skill?.index??-1);
  if(!builds.includes(loadout))loadout=builds[0]||'';
  const groups=describeOperator(record,tokens,loadout);
  const available=['skills','modules','basic','trait','talents','summons','engine'].filter(k=>groups.some(g=>g.tab===k));
  if(!available.includes(tab))tab=available[0]||'basic';
  for(const key of available){
    const button=document.createElement('button');button.type='button';button.textContent=labels[key];
    button.setAttribute('aria-pressed',String(tab===key));
    button.onclick=()=>{tab=preferredTab=key;render();};
    tabs.append(button);
  }
  if(groups.some(g=>g.tab===tab&&g.loadout)){
    const label=document.createElement('label');label.textContent='配装';
    const select=document.createElement('select');
    select.replaceChildren(...builds.map(key=>{
      const [id,slot]=key.split(':');const name=record.modules?.find(m=>m.uniEquipId===id)?.name||'无模组';
      return new Option(name+(slot!=='-1'?' · S'+(Number(slot)+1):''),key);
    }));
    select.value=loadout;select.onchange=()=>{loadout=select.value;render();};
    label.append(select);fields.append(label);
    const tip=document.createElement('p');tip.className='workspace-note';
    tip.textContent='配装选择适用于该配装的引擎参数。';fields.append(tip);
  }
  for(const group of groups.filter(g=>g.tab===tab)){
    const section=document.createElement('fieldset');
    const legend=document.createElement('legend'), body=document.createElement('div');
    legend.textContent=group.title;
    section.disabled=!page;
    section.append(legend);
    if(group.note){
      const note=document.createElement('p');note.className='operator-description';note.textContent=group.note;section.append(note);
    }
    body.className='operator-fields';body.append(...group.fields.map(control));section.append(body);fields.append(section);
  }
  reset.disabled=!page || (!stored[selected]&&!Object.keys(draft()).length);
}

function choose(id) {
  if(selected!==id)tab=preferredTab;
  selected=id;
  status.textContent=!page?'官方数值 · '+ids.length+' 名干员':page.roster.size?'':'请先选择本页干员';
  render();
}

function filter() {
  const query=find.value.trim().toLowerCase();
  const rarity=Number(findRarity.value), profession=findProfession.value;
  const available=ids.filter(id=>(!page||page.roster.has(id))&&matches(id,query,rarity,profession));
  operator.replaceChildren(...available.map(id=>new Option(records[id].name,id)));
  operator.disabled=!available.length;
  if(available.includes(selected))operator.value=selected;
  choose(operator.value);
  if(!available.length&&(!page||page.roster.size))status.textContent='没有匹配的干员';
}

function pageValues(name,id) {
  const bad=[...invalid.keys()].find(key=>page.roster.has(key.split('|',1)[0]));
  if(bad)throw new Error('请修正「'+records[bad.split('|',1)[0]].name+'」的无效输入');
  const roster=[...page.roster], overrides={};
  for(const operatorId of roster){
    const changes=drafts.get(operatorId), previous=stored[operatorId];
    if(changes && Object.keys(changes).length)overrides[operatorId]={changes};
    else if(!changes && previous)overrides[operatorId]=previous;
  }
  return { id, name:name.trim(), roster, overrides };
}
const newPageId=()=>crypto.randomUUID();

function commit(name,asCopy=false) {
  const feedback=asCopy?copyStatus:status;
  try {
    const id=asCopy||page.id==='draft'?newPageId():page.id;
    const next=pageValues(name,id);
    if(!next.name)throw new Error('请填写数值页名称');
    pages=saveBalancePage(next);
    workspaces.delete(page.id);
    workspaces.set(id,workspace(next));
    if(asCopy)copyDialog.close();
    choosePage(id);
    status.textContent='已保存 · '+next.roster.length+' 名干员';
  }catch(error){
    feedback.textContent=error.name==='QuotaExceededError'?'本机存储空间不足':error.reason||error.message;
  }
}

form.onsubmit=event=>{
  event.preventDefault();
  if(page?.roster.size && !rosterDialog.open && !copyDialog.open)commit(pageName.value);
};
reset.onclick=()=>{
  drafts.set(selected,{});
  for(const key of invalid.keys())if(key.startsWith(selected+'|'))invalid.delete(key);
  render();
  reset.disabled=true;
  status.textContent='已恢复原值，请保存数值页';
};
pageSelect.onchange=()=>choosePage(pageSelect.value);
pageName.oninput=()=>{page.name=pageName.value;status.textContent='有未保存的修改';};
$('balance-new').onclick=()=>{
  if(!workspaces.has('draft'))workspaces.set('draft',workspace({id:'draft',name:'',roster:[]}));
  choosePage('draft');
  openRoster();
};
$('balance-roster-open').onclick=openRoster;
$('balance-roster-cancel').onclick=()=>rosterDialog.close();
$('balance-roster-apply').onclick=()=>{
  page.roster=pendingRoster;
  rosterDialog.close();
  rosterSummary();
  filter();
  if(page.roster.size)status.textContent='名单已更新，请保存数值页';
};
rosterFind.oninput=rosterPicked.onchange=renderRoster;
rosterRarity.onchange=rosterProfession.onchange=renderRoster;
findRarity.onchange=findProfession.onchange=filter;
for(const select of [findRarity,rosterRarity]){
  select.replaceChildren(new Option('全部星级',''),
    ...[6,5,4,3,2,1].map(stars=>new Option(stars+' 星',String(stars))));
}
for(const select of [findProfession,rosterProfession]){
  select.replaceChildren(new Option('全部职业',''),
    ...PROFESSIONS.filter(([key])=>key).map(([key,label])=>new Option(label,key)));
}
copy.onclick=()=>{
  copyName.value=(pageName.value.trim()||'数值页').slice(0,37)+' 副本';
  copyStatus.textContent='';
  copyDialog.showModal();
  copyName.select();
};
$('balance-copy-cancel').onclick=()=>copyDialog.close();
$('balance-copy-save').onclick=()=>commit(copyName.value,true);
for(const input of [find,rosterFind,copyName]){
  input.onkeydown=event=>{
    if(event.key!=='Enter')return;
    event.preventDefault();
    if(input===copyName)commit(copyName.value,true);
  };
}
find.oninput=filter;
operator.onchange=()=>choose(operator.value);

try {
  await data.loadAll('chess','assets');
  const library=await loadOperatorLibrary(data,{overrides:{}});
  records=library.operators;tokens=library.tokens;
  const assets=createAssets();
  assets.seed(data.getRaw('assets'));useAssets(assets);
  ids=AVAILABLE_IDS.filter(id=>records[id]).sort((a,b)=>records[a].name.localeCompare(records[b].name,'zh-CN'));
  pages=readBalancePages();legacyPage=legacyBalancePage();
  pageSelect.disabled=$('balance-new').disabled=false;
  choosePage('');
}catch(error){status.textContent='干员数据载入失败 · '+error.message;}
terminalReady();
