const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert')
;(async()=>{
const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'vsd-')),ext=dir+'/ext'
fs.cpSync(path.resolve(__dirname,'../extension'),ext,{recursive:true})
const w=ext+'/worker.js'
fs.writeFileSync(w,fs.readFileSync(w,'utf8').replace('!publicIP(d.ip)',"(!publicIP(d.ip)&&d.ip!=='127.0.0.1')"))
const mp4=require('child_process').execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=s=64x64:d=1','-movflags','frag_keyframe+empty_moov','-f','mp4','-'])
const server=http.createServer((req,res)=>{
 const p=req.url
 if(p==='/')return res.end('<iframe src="http://localhost:'+server.address().port+'/player"></iframe>')
 if(p==='/player')return res.end('<script>for(const f of ["clip?x=1","clip?x=1","vi.vtt","a.m3u8","b.mpd","seg.ts","1.m4s"])fetch("/"+f)</script>')
 if(p.startsWith('/clip')){res.setHeader('Content-Type','video/mp4');return res.end(mp4)}
 res.end('ok')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
let ctx
try{
ctx=await chromium.launchPersistentContext(dir+'/profile',{executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox','--disable-extensions-except='+ext,'--load-extension='+ext]})
let sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:5000})
const p=await ctx.newPage()
await p.goto('http://127.0.0.1:'+server.address().port)
await p.waitForTimeout(700)
const data=await sw.evaluate(()=>chrome.storage.session.get(null))
const [k]=Object.keys(data),rows=data[k]?.items||[]
console.log(rows.map(x=>x.type))
assert.deepEqual(rows.map(x=>x.type).sort(),['dash','hls','mp4','vtt'])
assert(rows.every(x=>x.frame>0)&&rows.some(x=>x.vi))
const ui=await ctx.newPage()
ui.on('pageerror',e=>{throw e})
await ui.goto(sw.url().replace('worker.js','index.html'))
await ui.evaluate(async k=>{key=k;await reload()},k)
assert.equal(await ui.locator('article').count(),4)
// ANALYZER
}finally{await ctx?.close();server.close();fs.rmSync(dir,{recursive:true,force:true})}
})()
