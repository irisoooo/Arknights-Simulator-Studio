const open=new Promise((resolve,reject)=>{
 const req=indexedDB.open('interlude-media',1)
 req.onupgradeneeded=()=>req.result.createObjectStore('files')
 req.onerror=()=>reject(req.error)
 req.onsuccess=()=>resolve(req.result)
})
export const kind=key=>/\.(png|webp|jpe?g|avif|gif)$/i.test(key)?'图片':/\.(wav|ogg|mp3|m4a|flac)$/i.test(key)?'音频':/\.(skel|atlas|json|atlas.txt|skel.bytes)$/i.test(key)?'配套文件':''
export async function request(fn,mode='readonly'){
 const db=await open
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('files',mode)
  tx.onabort=()=>reject(tx.error||Error('写入失败'))
  const result=fn(tx.objectStore('files'))
  tx.oncomplete=()=>resolve(result?.result)
 })
}
export const list=()=>request(store=>store.getAllKeys())
export const get=key=>request(store=>store.get(key))
export async function ingest(files,progress){
 const seen=new Set(await list())
 let added=0,skipped=0,batch=[]
 for(const file of files){
  const key=file.webkitRelativePath||file.name
  if(!kind(key)||seen.has(key)||!file.size){skipped++;continue}
  seen.add(key);batch.push([key,file])
 }
 for(let i=0;i<batch.length;i+=40){
  const chunk=batch.slice(i,i+40)
  await request(store=>{for(const [key,file] of chunk)store.add(file,key)},'readwrite')
  added+=chunk.length;progress(added,batch.length)
 }
 return {added,skipped}
}
