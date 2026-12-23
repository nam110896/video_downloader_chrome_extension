const S=chrome.storage.session,L=chrome.storage.local
const mimeMap={'video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov','application/vnd.apple.mpegurl':'hls','application/x-mpegurl':'hls','audio/mpegurl':'hls','application/dash+xml':'dash','text/vtt':'vtt','application/x-subrip':'srt'}
function publicIP(ip=''){
 if(ip.includes(':'))return /^[23][\da-f]{3}:/i.test(ip)&&!/^200[12]:/i.test(ip)
 const [a,b]=ip.split('.').map(Number)
 return a>0&&a<224&&![10,127].includes(a)&&!(a===100&&b>=64&&b<=127||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&[0,168].includes(b)||a===198&&[18,19].includes(b))
}
let queue=Promise.resolve()
function edit(id,fn){
 const k='tab'+id
 queue=queue.then(async()=>{
 const data=(await S.get(k))[k]||{items:[],frames:{}}
 const config=await L.get({enabled:true,limit:200,ttl:60})
 if(!config.enabled||!fn(data,config)){
 await S.remove(k)
 }else{
 data.time=Date.now()
 data.items=data.items.slice(-config.limit)
 await S.set({[k]:data})
 }
 await chrome.action.setBadgeText({tabId:id,text:data.items.length&&config.enabled?String(data.items.length):''})
 }).catch(()=>{})
}
chrome.webRequest.onResponseStarted.addListener(d=>{
 const id=d.tabId
 if(id<0)return
 if(d.type==='main_frame')return edit(id,x=>{x.items=[];return false})
 if(d.statusCode<200||d.statusCode>=300||!publicIP(d.ip))return
 const u=new URL(d.url)
 if(u.username||u.password||u.hostname.endsWith('.local'))return
 if(d.type==='sub_frame')return edit(id,x=>{
 if(Object.keys(x.frames).length<100)x.frames[d.frameId]=d.url
 return true})
 const header=n=>d.responseHeaders?.find(h=>h.name.toLowerCase()===n)?.value||''
 const mime=header('content-type').split(';')[0].trim().toLowerCase()
 const p=u.pathname.toLowerCase()
 if(/\.(ts|m4s|m4a|cmfv|cmfa|aac)$|\/(init|seg(ment)?|chunk|frag)[-_.\d].*\.mp4$/.test(p)||/^(audio\/(?!mpegurl)|text\/html|video\/mp2t)/.test(mime))return
 const ext=p.match(/\.(mp4|mov|m4v|webm|m3u8|mpd|vtt|webvtt|srt)$/)?.[1]
 const type=({m3u8:'hls',mpd:'dash',webvtt:'vtt'})[ext]||ext||mimeMap[mime]
 if(!type)return
 edit(id,x=>{
 const size=Number(header('content-range').split('/')[1]||header('content-length'))
 const item={url:d.url,domain:u.host,type,mime,size,frame:d.frameId,parent:d.parentFrameId,origin:d.initiator,iframe:x.frames[d.frameId],vi:/^vi\b/i.test(header('content-language'))||/\b(vi|vie|vietnamese)\b/i.test(d.url)}
 const i=x.items.findIndex(y=>y.url===d.url)
 if(i<0)x.items.push(item)
 else x.items[i]=item
 return true})
},{urls:['http://*/*','https://*/*']},['responseHeaders'])
chrome.tabs.onRemoved.addListener(id=>edit(id,()=>false))
chrome.runtime.onInstalled.addListener(()=>chrome.alarms.create('clean',{periodInMinutes:5}))
chrome.alarms.onAlarm.addListener(async()=>{
 const {ttl}=await L.get({ttl:60})
 for(const [k,v] of Object.entries(await S.get(null)))if(k.startsWith('tab')&&Date.now()-v.time>ttl*60000)edit(+k.slice(3),x=>Date.now()-x.time<=ttl*60000)
})
const host='com.vsd.downloader'
const jobs=new Map()
chrome.runtime.onMessage.addListener((m,s,reply)=>{
 if(s.url!==chrome.runtime.getURL('index.html'))return
 if(m.action==='ping'){
 chrome.runtime.sendNativeMessage(host,{action:'ping'}).then(reply,()=>reply({ok:false}))
 return true
 }
 if(m.action!=='download')return
 ;(async()=>{
 const all=await S.get(null)
 if(!Object.values(all).some(t=>t.items?.some(x=>x.url===m.url&&x.type===m.type&&['dash','hls'].includes(x.type))))return reply({ok:false,error:'Nguồn đã hết hạn.'})
 if(jobs.size)return reply({ok:false,error:'Hãy hoàn thành tác vụ Companion hiện tại trước.'})
 const port=chrome.runtime.connectNative(host)
 jobs.set(m.url,port)
 let sent=false
 port.onMessage.addListener(r=>{if(!sent){sent=true;reply(r)}})
 port.onDisconnect.addListener(()=>{void chrome.runtime.lastError;jobs.delete(m.url);if(!sent)reply({ok:false})})
 port.postMessage(m)
 })().catch(()=>reply({ok:false}))
 return true
})
