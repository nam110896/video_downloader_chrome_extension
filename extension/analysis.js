function parseMedia(type,text){
 const variants=[],tracks=[]
 if(type==='hls'){
 if(!text.trimStart().startsWith('#EXTM3U'))throw Error('Playlist HLS không hợp lệ')
 if(/^#EXT-X-(SESSION-)?KEY:(?!METHOD=NONE(?:,|$))/mi.test(text))throw Error('Luồng được bảo vệ hoặc mã hóa')
 for(const line of text.split(/\r?\n/)){
 const attr=k=>line.match(new RegExp('(?:[:,])'+k+'="?(.*?)"?(?:,|$)'))?.[1]
 if(line.startsWith('#EXT-X-STREAM-INF:')){
 const h=attr('RESOLUTION')?.split('x')[1]
 variants.push({id:String(variants.length),label:(h?h+'p':'Video')+' · '+Math.round((+attr('BANDWIDTH')||0)/1000)+' kb/s'})
 }
 if(line.startsWith('#EXT-X-MEDIA:'))tracks.push([attr('TYPE'),attr('NAME'),attr('LANGUAGE')].filter(Boolean).join(' · '))
 }
 if(!variants.length)variants.push({id:'0',label:'HLS · Chất lượng nguồn'})
 }else{
 if(/<!DOCTYPE/i.test(text))throw Error('XML không hỗ trợ')
 const doc=new DOMParser().parseFromString(text,'application/xml')
 if(doc.documentElement.localName!=='MPD')throw Error('MPD không hợp lệ')
 if(doc.getElementsByTagNameNS('*','ContentProtection').length)throw Error('DASH có ContentProtection')
 for(const r of doc.getElementsByTagNameNS('*','Representation')){
 const get=k=>r.getAttribute(k)||r.parentElement.getAttribute(k)||''
 const kind=get('contentType')||get('mimeType').split('/')[0]
 const label=[get('height')?get('height')+'p':kind,get('lang'),Math.round(+get('bandwidth')/1000)+' kb/s'].filter(Boolean).join(' · ')
 if(kind==='video'||get('height'))variants.push({id:r.getAttribute('id')||'',label})
 else tracks.push(label)
 }
 }
 return {variants,tracks}
}
function toSrt(text){
 const cues=[]
 for(const block of text.replace(/\r/g,'').split(/\n[ \t]*\n/)){
 const lines=block.split('\n')
 if(/^(NOTE|STYLE|REGION)\b/.test(lines[0]))continue
 const i=lines.findIndex(l=>l.includes('-->'))
 if(i<0)continue
 const m=lines[i].match(/^((?:\d+:)?\d\d:\d\d\.\d{3})\s+-->\s+((?:\d+:)?\d\d:\d\d\.\d{3})/)
 if(!m)throw Error('Mốc thời gian VTT không hợp lệ')
 const time=t=>(t.split(':').length===2?'00:':'')+t.replace('.',',')
 cues.push([cues.length+1,time(m[1])+' --> '+time(m[2]),...lines.slice(i+1)].join('\r\n'))
 }
 if(!cues.length)throw Error('Không có câu phụ đề')
 return cues.join('\r\n\r\n')+'\r\n'
}
async function readSource(url){
 const res=await fetch(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)})
 if(!res.ok)throw Error('HTTP '+res.status+' · Hãy phát lại để lấy nguồn mới.')
 const reader=res.body.getReader(),decoder=new TextDecoder()
 let size=0,text=''
 while(true){
 const {value,done}=await reader.read()
 if(done)return text+decoder.decode()
 if((size+=value.length)>4194304){await reader.cancel();throw Error('Tệp vượt 4 MB')}
 text+=decoder.decode(value,{stream:true})
 }
}
async function checkVideo(url){
 const res=await fetch(url,{headers:{Range:'bytes=0-1048575'},redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)})
 if(!res.ok)throw Error('HTTP '+res.status+' · Không thể kiểm tra video')
 const reader=res.body.getReader()
 let data=''
 try{
 while(data.length<1048576){
 const {done,value}=await reader.read()
 if(done)break
 data+=new TextDecoder('latin1').decode(value)
 }
 }finally{await reader.cancel()}
 if(/pssh|encv|enca|<ContentProtection/.test(data))throw Error('Có dấu hiệu mã hóa. Đã dừng tải.')
 if(!data||/^\s*(?:<|#EXTM3U)/.test(data))throw Error('Phản hồi không phải video trực tiếp')
}
