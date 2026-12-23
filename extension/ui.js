const $=id=>document.getElementById(id),L=chrome.storage.local,S=chrome.storage.session
let key,items=[],title=''
const sub=x=>['vtt','srt'].includes(x.type)
function add(parent,tag,text=''){
 const e=document.createElement(tag);e.textContent=text;parent.append(e);return e
}
function btn(parent,label,fn,primary=false){
 const b=add(parent,'button',label)
 if(primary)b.className='primary'
 b.onclick=async()=>{b.disabled=true
 try{await fn()}catch(e){add(parent.parentElement,'small',e.message)}finally{b.disabled=false}}
 return b
}
function render(){
 $('list').replaceChildren()
 const f=$('filter').value
 const videos=items.filter(x=>!sub(x)).length
 $('state').textContent=!$('enabled').checked?'Đã tạm dừng':videos? videos+' nguồn video · '+(items.length-videos)+' phụ đề':'Đang theo dõi · Chưa thấy video'
 $('note').textContent=!items.length?'Hãy tải lại trang, phát video và bật phụ đề rồi mở lại tiện ích.':items.some(sub)?'':'Không phát hiện phụ đề rời. Video có thể sử dụng hard-sub.'
 for(const x of items.filter(x=>!f||(f==='sub'?sub(x):x.type.toUpperCase()===f))){
 const a=add($('list'),'article')
 add(a,'b',x.type.toUpperCase()+'  ·  '+x.domain+(sub(x)&&x.vi?'  ·  Tiếng Việt':''))
 add(a,'small',x.url.split('?')[0].split('/').pop().slice(0,60)+(x.frame?' • iframe '+x.frame:'')+(x.size?' • '+(x.size/1048576).toFixed(2)+' MB':''))
 const info=add(a,'details');add(info,'summary','Thông tin nguồn')
 add(info,'small',[title,x.mime,x.iframe&&new URL(x.iframe).host,x.url.split('?')[0]].filter(Boolean).join(' · '))
 const row=add(a,'div')
 btn(row,'Sao chép URL',async()=>{await navigator.clipboard.writeText(x.url);add(a,'small','Đã sao chép')})
 actions(a,row,x)
 }
}
async function reload(){items=(await S.get(key))[key]?.items||[];render()}
async function init(){
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
 key='tab'+tab.id;title=tab.title||'Video'
 for(const [id,value] of Object.entries(await L.get({enabled:true,ttl:60,limit:200}))){
 const el=$(id),field=id==='enabled'?'checked':'value'
 el[field]=value
 el.onchange=async()=>{
 if(!el.checkValidity()){el[field]=value;return}
 await L.set({[id]:id==='enabled'?el.checked:Number(el.value)})
 if(id==='enabled'&&!el.checked){
 await S.remove(Object.keys(await S.get(null)).filter(k=>k.startsWith('tab')))
 for(const t of await chrome.tabs.query({}))await chrome.action.setBadgeText({tabId:t.id,text:''})
 }
 await reload()}
 }
 $('filter').onchange=render;$('refresh').onclick=reload
 $('clear').onclick=async()=>{await S.remove(key);await chrome.action.setBadgeText({tabId:tab.id,text:''});reload()}
 $('history').onclick=()=>chrome.tabs.create({url:'chrome://downloads/'})
 await reload()
}
function cleanName(x){
 return 'Video - '+title.replace(/[\x00-\x1f\\/:*?"<>|~]/g,' ').replace(/\s+/g,' ').trim().slice(0,95)+'-Tab'+key.slice(3)+'.'+x.type
}
async function download(a,x,url=x.url){
 const running=await chrome.downloads.search({state:'in_progress'})
 if(running.some(d=>d.url===url))throw Error('Tệp này đang tải')
 const id=await chrome.downloads.download({url,filename:cleanName(x),saveAs:true,conflictAction:'uniquify'})
 const bar=add(a,'progress'),msg=add(a,'small')
 const stop=btn(a,'Hủy tải',()=>chrome.downloads.cancel(id))
 let last=0,time=Date.now()
 async function poll(){
 const [d]=await chrome.downloads.search({id})
 if(!d||d.state!=='in_progress'){
 stop.remove();bar.remove()
 msg.textContent=!d?'Đã xóa':d.state==='complete'?'Đã tải xong':d.error==='USER_CANCELED'?'Đã hủy':'Tải gián đoạn · '+d.error
 if(url.startsWith('blob:'))URL.revokeObjectURL(url)
 return
 }
 const speed=(d.bytesReceived-last)*1000/Math.max(1,Date.now()-time)
 last=d.bytesReceived;time=Date.now()
 if(d.totalBytes>0){bar.max=d.totalBytes;bar.value=last}
 msg.textContent=(last/1048576).toFixed(1)+' MB · '+Math.round(speed/1024)+' KB/s'+(speed&&d.totalBytes>0?' · còn '+Math.ceil((d.totalBytes-last)/speed)+' giây':'')
 setTimeout(poll,1000)
 }
 await poll()
}
async function native(message){
 const r=await chrome.runtime.sendMessage(message)
 if(!r?.ok)throw Error(r?.error||'Chưa kết nối Companion. Hãy đăng ký ứng dụng Windows.')
 return r
}
$('connect').onclick=async()=>{
 try{await native({action:'ping'});$('note').textContent='Companion đã kết nối'}
 catch(e){$('note').textContent=e.message}
}
function actions(a,row,x){
 if(['hls','dash'].includes(x.type)){
 const result=add(a,'section')
 btn(row,'Phân tích',async()=>{
 result.replaceChildren()
 const {variants,tracks}=parseMedia(x.type,await readSource(x.url))
 add(result,'small',tracks.join(' • ')||'Không thấy track rời trong danh sách này.')
 if(!variants.length)return add(result,'small','Không thấy video.')
 const select=add(result,'select')
 for(const v of variants)add(select,'option',v.label).value=v.id
 btn(result,'Tải MP4 qua Companion',async()=>{
 await native({action:'download',url:x.url,type:x.type,quality:select.value})
 add(result,'small','Xem cửa sổ Companion để chọn nơi lưu và theo dõi.')
 },true)
 },true)
 }else{
 btn(row,'Tải '+x.type.toUpperCase(),async()=>{if(!sub(x))await checkVideo(x.url);await download(a,x)},true)
 if(x.type==='vtt')btn(row,'Lưu SRT',async()=>{
 const s=toSrt(await readSource(x.url))
 await download(a,{...x,type:'srt'},URL.createObjectURL(new Blob([s],{type:'text/plain;charset=utf-8'})))
 })
 }
}
init()
