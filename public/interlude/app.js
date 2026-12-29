import { LINE_FIELDS as fields, PORTRAIT_DEFAULTS, parseStory } from '/shared/interlude.js'
import { decodeStory, exportStory, openStoryFile } from './story-file.js'
const $=id=>document.getElementById(id)
const params=new URLSearchParams(location.search)
const campaign=params.get('campaign')
const reader=!!campaign||params.has('reader')
const status=text=>$(playing?'play-status':reader?'reader-status':'status').textContent=text
const key='interlude.project.1',runKey='interlude.run',returnKey='interlude.return',readerKey='interlude.reader'
const blank=()=>({type:'line',who:'旁白',words:'',bg:'',left:'',right:'',audio:'',sfx:'',fit:'contain',side:'',...PORTRAIT_DEFAULTS})
const sample={version:1,title:'未命名幕间',nodes:[
 {...blank(),words:'过了午夜，山谷里就没有车了。'},
 {...blank(),who:'报务员',words:'那桥上的灯是谁的？'},
 {...blank(),words:'信号塔亮了一下，铁轨开始震动。'},
 {...blank(),who:'守灯人',words:'把灯打过去。看看车上还有没有人。'}]}
let book=structuredClone(sample),at=0,history=[],levels=[],playing=false,auto=false,timer
const indexed=new Map(), portraits=new Map(), stageParts=new WeakMap()
const sides=['left','right']
if(campaign){
 $('reader-back').href='/studio/workspace.html#story-stage/'+encodeURIComponent(campaign)
 $('reader-back').textContent='‹ 返回关卡'
 $('reader-file').hidden=true
}
const mediaTypes={portrait:'立绘',background:'背景',cg:'CG',music:'音乐',sfx:'音效'}
function mediaKind(item){
 if(item.type!=='background')return item.type
 if(/^(?:cg_|\d+_i\d)/i.test(item.label))return 'cg'
 if(/^(?:bg_|\d+_g\d+_)/i.test(item.label))return 'background'
 return /\/(?:images|imgs)\//.test(item.url) ? 'cg' : 'background'
}
const music=new Audio(),effect=new Audio()
let musicKey='',muted=false
function silent(){
 music.pause();music.removeAttribute('src');music.onended=null;musicKey=''
 effect.pause();effect.removeAttribute('src')
}
function playAudio(el,url){
 el.src=url
 el.play().catch(error=>{if(error.name!=='AbortError')status('音频暂不可播放')})
}
function sound(node,changed){
 const bgm=node?.type==='line'?indexed.get(node.audio):null
 const next=bgm?.type==='music'?bgm.url:''
 if(next!==musicKey){
  music.pause();music.onended=null;musicKey=next
  if(next){
   music.loop=!bgm.intro
   if(bgm.intro)music.onended=()=>{music.loop=true;playAudio(music,next)}
   playAudio(music,bgm.intro||next)
  }
 }
 if(changed){
  effect.pause()
  const clip=indexed.get(node?.sfx)
  if(clip?.type==='sfx')playAudio(effect,clip.url)
 }
}
const current=()=>book.nodes[at]
const clamped=n=>Math.min(book.nodes.length-1,Math.max(0,Number(n)|0))
if(!reader)try{
 const saved=JSON.parse(localStorage.getItem(key))
 if(saved){book=parseStory(saved.book);at=clamped(saved.at)}
}catch{status('草稿读取失败')}
function save(){
 if(reader)return
 try{localStorage.setItem(key,JSON.stringify({book,at}));if(!playing)status('已保存到本机')}
 catch{status('本地空间不足，请导出剧本')}
}
function remember(){history.push({book:structuredClone(book),at});if(history.length>25)history.shift();$('undo').disabled=false}
function nameOf(n){return n.type==='battle'?'作战　'+(n.name||'未绑定关卡'):n.who+'　'+n.words}
function button(label,action){
 const b=document.createElement('button');b.textContent=label;b.onclick=action;return b
}
function options(id,values,value,empty){
 const el=$(id)
 el.replaceChildren(new Option(empty,''))
 if(value&&!values.some(([v])=>v===value)){
  el.add(new Option(indexed.get(value)?.label||'不可用 · '+leaf(value),value))
 }
 for(const [v,label] of values)el.add(new Option(label,v))
 el.value=value
}
async function fetchLevels(){
 try{
  const data=await readJson('/api/levels')
  levels=data.levels.map(x=>x.level).filter(l=>l&&typeof l.id==='string'&&typeof l.name==='string')
 }catch{levels=[]}
}
function leaf(url){
 try{return decodeURIComponent(url.split('/').at(-1))}catch{return url.split('/').at(-1)}
}
async function readJson(url){
 const response=await fetch(url,{cache:'no-store'})
 if(!response.ok)throw Error('无法读取本地数据')
 return response.json()
}
async function loadMedia(){
 const [catalog,roster]=await Promise.allSettled([
  readJson('/assets/local/interlude/catalog.json'),readJson('/data/gamedata/character_table.json')
 ])
 const names=new Map(Object.entries(roster.value||{}).map(([key,value])=>[key.slice(5),value.name]))
 const entries=(catalog.value||[]).filter(item=>item.type in mediaTypes && item.url.startsWith('/assets/local/interlude/'))
 const byLabel=new Map(entries.filter(item=>item.type==='music').map(item=>[item.label,item.url]))
 for(const item of entries){
  if(item.type==='music'){
   if(item.label.endsWith('_intro')&&byLabel.has(item.label.replace(/_intro$/,'_loop')))continue
   if(item.label.endsWith('_loop')){
    item.intro=byLabel.get(item.label.replace(/_loop$/,'_intro'))
    item.label=item.label.slice(0,-5)
   }
  }
  if(item.type==='portrait'){
   const folder=leaf(item.url.slice(0,item.url.lastIndexOf('/')))
   const match=folder.match(/^(?:char|avg(?:new)?)_(npc_\d+|\d+_[a-z0-9]+)(?:_|$)/i)
   const actor=match ? match[1].toLowerCase() : folder
   const name=names.get(actor)||actor
   if(!portraits.has(actor))portraits.set(actor,{name,items:[]})
   portraits.get(actor).items.push(item)
   item.actor=actor
   item.variant=folder===item.label?'默认立绘':item.label
   item.label=name+' · '+item.label
  }
  indexed.set(item.url,item)
  if(item.intro)indexed.set(item.intro,item)
 }
 return [...new Set(indexed.values())].map(item=>({key:item.url,...item,kind:mediaKind(item)}))
  .sort((a,b)=>a.type.localeCompare(b.type)||a.label.localeCompare(b.label,'zh-CN'))
}
function searchMedia(entries){
 const query=$('query').value.trim().toLowerCase()
 return query ? entries.filter(item=>(item.label+' '+item.key).toLowerCase().includes(query)) : entries
}
function portraitOptions(side,n){
 const actor=indexed.get(n[side])?.actor || ''
 const query=$('query').value.trim().toLowerCase()
 const characters=[...portraits.entries()].filter(([key,group])=>key===actor||!query||group.items.some(item=>
  (item.label+' '+item.url).toLowerCase().includes(query)))
 characters.sort((a,b)=>a[1].name.localeCompare(b[1].name,'zh-CN')||a[0].localeCompare(b[0]))
 options(side+'-character',characters.map(([key,group])=>[key,group.name]),actor,'无')
 const variants=portraits.get(actor)?.items||[]
 const labels=variants.map(item=>[item.url,
  variants.filter(variant=>variant.variant===item.variant).length>1?leaf(item.url.slice(0,item.url.lastIndexOf('/')))+' · '+item.variant:item.variant])
 options(side,labels,n[side],'无')
 $(side).disabled=!actor&&!n[side]
}
function updateMediaOptions(){
 const n=current()
 if(n.type!=='line')return
 const entries=searchMedia(libraryEntries),kind=$('media-kind').value
 for(const [id,type] of Object.entries({bg:'background',audio:'music',sfx:'sfx'})){
  const matches=entries.filter(item=>item.type===type && (id!=='bg'||!['background','cg'].includes(kind)||item.kind===kind))
  options(id,matches.slice(0,500).map(item=>[item.key,id==='bg'?mediaTypes[item.kind]+' · '+item.label:item.label]),n[id],'无')
 }
 for(const side of sides)portraitOptions(side,n)
}
function stage(el,n){
 if(!stageParts.has(el)){
  const parts={}
  for(const cls of ['wash','bg',...sides]){
   const img=document.createElement('img')
   img.alt='';img.className=cls+' missing'
   img.onerror=()=>{if(img.dataset.asset)status('文件不可用 · '+leaf(img.dataset.asset))}
   el.append(img);parts[cls]=img
  }
  const caption=document.createElement('span')
  caption.className='battle-caption'
  el.append(caption);parts.caption=caption
  stageParts.set(el,parts)
 }
 const parts=stageParts.get(el),line=n.type==='line'
 function image(key,cls,type){
  const item=indexed.get(key),img=parts[cls]
  const url=item?.type===type?item.url:''
  if(url && img.dataset.asset!==url){img.dataset.asset=url;img.src=url}
  img.classList.toggle('missing',!url)
 }
 parts.caption.hidden=line
 parts.caption.textContent=line?'':'作战 · '+(n.name||'请选择关卡')
 image(line&&n.fit==='contain'?n.bg:'','wash','background')
 image(line?n.bg:'','bg','background')
 parts.bg.style.objectFit=n.fit==='cover'?'cover':'contain'
 for(const side of sides){
  image(line?n[side]:'',side,'portrait')
  const brightness=n[side+'Light']
  parts[side].classList.toggle('quiet',brightness==='dim'||(brightness==='auto'&&!!n.side&&n.side!==side))
  parts[side].style.setProperty('--offset',(Number(n[side+'X']||0)*100/48)+'%')
 }
}
function update(){
 const n=current()
 $('sample').textContent=nameOf(n)
 $('list').children[at].textContent=(at+1)+'　'+nameOf(n)
 stage($('monitor'),n)
}
function draw(){
 $('title').value=book.title
 $('list').replaceChildren(...book.nodes.map((n,i)=>{
  const item=button((i+1)+'　'+nameOf(n),()=>{at=i;draw();save()})
  if(i===at)item.className='active'
  return item
 }))
 const panel=$('list'),target=panel.children[at]
 const gap=target.getBoundingClientRect().top-panel.getBoundingClientRect().top
 if(gap<0||gap+target.offsetHeight>panel.clientHeight)panel.scrollTop+=gap-panel.clientHeight/2
 const n=current(),isBattle=n.type==='battle'
 $('lines').hidden=isBattle;$('fight').hidden=!isBattle
 if(isBattle)options('level',levels.map(l=>[l.id,l.name]),n.level,'请选择关卡')
 else{
  updateMediaOptions()
  for(const id of ['who','words','side','fit',...Object.keys(PORTRAIT_DEFAULTS)])$(id).value=n[id]
  for(const side of sides)$(side+'X-value').value=n[side+'X']+'%'
 }
 $('up').disabled=at===0;$('down').disabled=at===book.nodes.length-1
 $('delete').disabled=book.nodes.length===1;$('undo').disabled=!history.length
 library()
 update()
}
for(const id of ['title',...fields]){
 const el=$(id)
 el.onfocus=remember
 el.oninput=()=>{
  if(id==='title')book.title=el.value
  else current()[id]=el.value
  if(sides.includes(id))portraitOptions(id,current())
  if(id.endsWith('X'))$(id+'-value').value=el.value+'%'
  save()
  if(id==='words'||id==='who'){
   $('sample').textContent=nameOf(current());$('list').children[at].textContent=(at+1)+'　'+nameOf(current())
  }else update()
 }
}
for(const side of sides)$(side+'-character').onchange=()=>{
 remember()
 const group=portraits.get($(side+'-character').value)
 current()[side]=group?.items[0].url||''
 save();portraitOptions(side,current());update()
}
function edit(fn){
 remember();fn();save();draw()
}
$('level').onchange=()=>edit(()=>{
 current().level=$('level').value
 current().name=levels.find(l=>l.id===current().level)?.name||''
})
$('line').onclick=()=>edit(()=>{
 const n=current().type==='line'?{...current(),words:'',sfx:''}:blank()
 book.nodes.splice(++at,0,n)
})
$('battle').onclick=()=>edit(()=>book.nodes.splice(++at,0,{type:'battle',level:'',name:''}))
$('delete').onclick=()=>edit(()=>{book.nodes.splice(at,1);at=clamped(at)})
for(const [id,d] of [['up',-1],['down',1]])$(id).onclick=()=>edit(()=>{
 const n=book.nodes.splice(at,1)[0];at+=d;book.nodes.splice(at,0,n)
})
$('undo').onclick=()=>{const old=history.pop();if(old){({book,at}=old);save();draw()}}
$('refresh').onclick=async()=>{await fetchLevels();draw()}
$('export').onclick=()=>exportStory(book).catch(e=>status(e.message))
$('load').onclick=$('reader-file').onclick=()=>$('json').click()
$('json').onchange=async e=>{
 try{
  if(!e.target.files.length)return
  const next=parseStory(await openStoryFile(e.target.files[0]))
  if(!reader)remember()
  book=next;at=0
  if(reader)showReader()
  else{save();draw()}
 }catch(err){status(err.message)}
 finally{e.target.value=''}
}
let libraryEntries=[]
function library(){
 const type=$('media-kind').value
 const selected=searchMedia(libraryEntries).filter(item=>type==='all'||item.kind===type)
 $('count').textContent=selected.length+' 项'+(selected.length>150?' · 搜索可缩小范围':!libraryEntries.length?' · 本机剧情素材库为空':'')
 $('assets').replaceChildren(...selected.slice(0,150).map(item=>{
  const row=button(mediaTypes[item.kind]+'　'+item.label,()=>{
   if(current().type!=='line')return
   const field=({portrait:'left',background:'bg',music:'audio',sfx:'sfx'})[item.type]
   remember()
   current()[field]=item.key
   save();updateMediaOptions();update()
  })
  row.title=item.label+' · '+item.key
  row.disabled=current().type!=='line'
  return row
 }))
}
$('query').oninput=()=>{library();updateMediaOptions()}
$('media-kind').onchange=()=>{library();updateMediaOptions()}
function showReader(){
 $('edit').hidden=true;$('read').hidden=true;$('reader-entry').hidden=false
 $('reader-title').textContent=book?.title||'剧情播放器'
 $('reader-play').hidden=!book
}
function stop(){
 playing=false;auto=false;clearTimeout(timer);silent()
 $('read').classList.remove('clean')
 $('view').replaceChildren(); stageParts.delete($('view'))
 if(reader)showReader()
 else{$('edit').hidden=false;$('read').hidden=true;draw()}
}
function play(i){
 clearTimeout(timer)
 if(i>=book.nodes.length){stop();status('本篇已读完');return}
 const changed=!playing||clamped(i)!==at
 playing=true;at=clamped(i);save()
 $('edit').hidden=true;$('read').hidden=false;$('reader-entry').hidden=true
 $('back').textContent=reader?'‹ 剧情':'‹ 编辑器'
 $('play-status').textContent=''
 const n=current(),isBattle=n.type==='battle'
 $('name').textContent=book.title
 $('counter').textContent=(at+1)+' / '+book.nodes.length
 $('prev').disabled=at===0||book.nodes[at-1].type==='battle'
 $('next').textContent=isBattle?'开始作战':at===book.nodes.length-1?'结束':'下一句　›'
 $('auto').disabled=isBattle
 if(isBattle){auto=false;$('read').classList.remove('clean')}
 $('auto').textContent=auto?'停止自动':'自动'
 const panel=$('history')
 let start=at,end=at+1
 while(start>0&&at-start<2&&book.nodes[start-1].type==='line')start--
 while(!isBattle&&end<book.nodes.length&&end-start<4&&book.nodes[end].type==='line')end++
 const items=[]
 for(let j=start;j<end;j++){
  const line=book.nodes[j],b=button('',()=>play(j))
  const who=document.createElement('b'),words=document.createElement('span')
  who.textContent=line.type==='battle'?'作战':line.who
  words.textContent=line.type==='battle'?(line.name||'未绑定关卡'):line.words
  b.append(who,words);if(j===at)b.className='active';items.push(b)
 }
 panel.replaceChildren(...items)
 const active=panel.querySelector('.active')
 panel.scrollTop=Math.max(0,active.offsetTop-(panel.clientHeight-active.offsetHeight)/2)
 stage($('view'),n)
 sound(n,changed)
 if(auto)timer=setTimeout(next,1800+n.words.length*105)
}
function next(){
 const n=current()
 if(n.type==='battle'){
  if(!levels.some(l=>l.id===n.level)){status('找不到已绑定的关卡');return}
  try{
   if(reader&&!campaign)sessionStorage.setItem(readerKey,JSON.stringify(book))
   const destination=reader?campaign?'/interlude/index.html?campaign='+encodeURIComponent(campaign):'/interlude/index.html?reader=1':'/interlude/index.html'
   sessionStorage.setItem(runKey,JSON.stringify({level:n.level,at,title:book.title,destination}))
  }catch{status('本次剧情进度无法保存');return}
  location.assign('/studio/play.html?level='+encodeURIComponent(n.level)+'&squad=1'+(campaign?'&story='+encodeURIComponent(campaign):''))
 }else play(at+1)
}
$('try').onclick=()=>play(at)
$('reader-play').onclick=()=>play(0);$('back').onclick=stop;$('next').onclick=next
$('prev').onclick=()=>play(at-1)
$('auto').onclick=()=>{auto=!auto;play(at)}
$('hide').onclick=()=>$('read').classList.add('clean')
$('view').onclick=()=>{if($('read').classList.contains('clean'))$('read').classList.remove('clean');else if(current().type!=='battle')next()}
$('mute').onclick=()=>{
 muted=!muted;music.muted=effect.muted=muted
 if(!muted&&music.src&&music.paused)music.play().catch(()=>{})
 $('mute').textContent=muted?'开启声音':'静音'
}
document.addEventListener('keydown',e=>{
 if(!playing||e.repeat)return
 if(e.key==='Escape'){stop();return}
 if(e.code==='Space'&&e.target.closest?.('button,input,select,textarea'))return
 if(e.code==='Space'||e.key==='ArrowRight'){e.preventDefault();next()}
 if(e.key==='ArrowLeft'&&!$('prev').disabled)play(at-1)
})
let returned=null
try{returned=JSON.parse(sessionStorage.getItem(returnKey)||'null')}catch{/* 过期的继续记录 */}
sessionStorage.removeItem(runKey)
sessionStorage.removeItem(returnKey)
if(reader){
 $('edit').hidden=true
 book=null
}
const [mediaCatalog]=await Promise.all([loadMedia(),fetchLevels()])
libraryEntries=mediaCatalog
if(reader){
 try{
  const incoming=new URLSearchParams(location.hash.slice(1)).get('book')
  if(campaign)book=parseStory((await readJson('/api/interlude-stories/'+encodeURIComponent(campaign))).book)
  else if(incoming)book=parseStory(await decodeStory(incoming))
  else if(returned)book=parseStory(JSON.parse(sessionStorage.getItem(readerKey)))
 }catch(error){status(error.message)}
 showReader()
}else{draw();$('edit').hidden=false}
if(returned&&book&&returned.title===book.title&&book.nodes[returned.at]?.level===returned.level){
 if(reader&&returned.success&&returned.at+1>=book.nodes.length)status('本篇已读完')
 else play(returned.at+(returned.success?1:0))
}
