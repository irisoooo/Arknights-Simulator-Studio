export function storyStageUrl(id){
 return typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id)?'/studio/workspace.html#story-stage/'+encodeURIComponent(id):''
}

// 只对从剧情发起的同一关生效。
export function attachInterlude(dialog,levelId,success){
 try{
  const pending=JSON.parse(sessionStorage.getItem('interlude.run'))
  if(!pending||pending.level!==levelId)return
  const row=dialog.querySelector('.operation-result__actions')
  if(!row)return
  const btn=document.createElement('button')
  btn.type='button';btn.className='menu__button menu__button--primary'
  btn.textContent=success?'继续剧情':'返回幕间'
  btn.addEventListener('click',()=>{
   sessionStorage.setItem('interlude.return',JSON.stringify({...pending,success}))
   const destination = pending.destination?.startsWith('/interlude/index.html?') ? pending.destination : '/interlude/index.html'
   window.top.location.assign(destination)
  })
  row.prepend(btn)
 }catch(e){console.warn('幕间扩展不可用',e)}
}
