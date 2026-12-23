const fs=require('fs'),vm=require('vm'),assert=require('assert/strict')
process.chdir(__dirname+'/../extension')
let data={},handler
const event={addListener(){}},store={async get(k){return typeof k==='object'&&k?k:data},async set(x){Object.assign(data,x)},async remove(k){delete data[k]}}
const chrome={storage:{session:store,local:store},action:{async setBadgeText(){}},alarms:{onAlarm:event},runtime:{onInstalled:event,onMessage:event},tabs:{onRemoved:event},webRequest:{onResponseStarted:{addListener(fn){handler=fn}}}}
function boot(){
 const ctx=vm.createContext({chrome,URL})
 vm.runInContext(fs.readFileSync('worker.js','utf8'),ctx)
 return ctx
}
;(async()=>{
let ctx=boot()
function send(file,type='media',mime='',ip='8.8.8.8'){
 handler({url:'https://cdn.example.org/'+file,frameId:3,parentFrameId:0,tabId:5,statusCode:200,type,ip,responseHeaders:[{name:'Content-Type',value:mime}]})
}
send('player','sub_frame')
send('clip?t=a','media','video/mp4');send('clip?t=a','media','video/mp4')
for(const f of ['vi.vtt','a.mpd','b.m3u8','abc.ts','123.m4s'])send(f)
send('private.mp4','media','','127.0.0.1')
await vm.runInContext('queue',ctx)
assert.deepEqual([...data.tab5.items].map(x=>x.type),['mp4','vtt','dash','hls'])
assert(data.tab5.items[1].vi&&data.tab5.items[0].iframe.endsWith('/player'))
ctx=boot();send('more.webm');await vm.runInContext('queue',ctx)
assert.equal(data.tab5.items.length,5)
console.log('Detector, MIME, iframe, session restart, dedup, private IP OK')
})()
const {JSDOM}=require('jsdom')
const c=vm.createContext({DOMParser:new JSDOM('').window.DOMParser})
vm.runInContext(fs.readFileSync('analysis.js','utf8'),c)
assert.match(c.parseMedia('hls','#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1280x720\nv.m3u8').variants[0].label,/720p/)
assert.throws(()=>c.parseMedia('hls','#EXTM3U\n#EXT-X-KEY:METHOD=AES-128'))
assert.throws(()=>c.parseMedia('dash','<MPD><ContentProtection/></MPD>'))
const d=c.parseMedia('dash','<MPD><AdaptationSet contentType="video"><Representation id="7" height="1080"/></AdaptationSet><AdaptationSet contentType="audio"><Representation id="8"/></AdaptationSet></MPD>')
assert.equal(d.variants[0].id,'7');assert.match(d.tracks[0],/audio/)
assert.equal(c.toSrt('WEBVTT\n\n00:01.123 --> 00:03.234\nChào bạn'),'1\r\n00:00:01,123 --> 00:00:03,234\r\nChào bạn\r\n')
console.log('HLS DASH DRM VTT OK')
