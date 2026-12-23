const {chromium}=require('playwright'),assert=require('assert'),path=require('path'),fs=require('fs')
;(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
try{
const page=await browser.newPage({viewport:{width:440,height:760}})
const errors=[]
page.on('pageerror',e=>errors.push(e))
const mp4=require('child_process').execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=s=64x64:d=1','-movflags','frag_keyframe+empty_moov','-f','mp4','-'])
await page.route('https://media.example.org/**',r=>{
 const name=r.request().url().split('/').pop()
 if(name==='movie.mp4')return r.fulfill({body:mp4,contentType:'video/mp4'})
 if(name==='master.m3u8')return r.fulfill({body:'#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720\nv.m3u8'})
 if(name==='vi.vtt')return r.fulfill({body:'WEBVTT\n\n00:00.012 --> 00:01.345\nThử nghiệm'})
 return r.fulfill({path:path.join(__dirname,'../extension',name)})
})
await page.addInitScript(()=>{
 const items=['movie.mp4','master.m3u8','vi.vtt'].map((name,i)=>({type:['mp4','hls','vtt'][i],domain:'media.example.org',url:location.origin+'/'+name,vi:i===2,frame:2}))
 window.saved=[]
 window.chrome=window.chrome||{}
 Object.assign(chrome,{tabs:{query:async()=>[{id:1,title:'Phim thử'}]},storage:{session:{get:async()=>({tab1:{items}})},local:{get:async o=>o}},downloads:{search:async q=>q.id?[{state:'complete'}]:[],download:async o=>{saved.push(await (await fetch(o.url)).arrayBuffer());return saved.length}}})
})
await page.goto('https://media.example.org/index.html')
await page.getByText('Phân tích',{exact:true}).click()
await page.waitForSelector('article option',{state:'attached'})
assert.match(await page.locator('article option').innerText(),/720p/)
await page.getByText('Tải MP4',{exact:true}).click()
await page.getByText('Lưu SRT',{exact:true}).click()
await page.waitForFunction(()=>saved.length===2,null,{timeout:3000})
assert.deepEqual(await page.evaluate(()=>Array.from(new Uint8Array(saved[0]))),[...mp4])
assert.match(await page.evaluate(()=>new TextDecoder().decode(saved[1])),/00:00:00,012 --> 00:00:01,345\r\nThử nghiệm/)
await page.selectOption('#filter','sub')
assert.equal(await page.locator('article').count(),1)
assert.deepEqual(errors,[])
console.log('Popup, HLS selector, MP4 bytes, SRT, filter OK (Chrome APIs simulated)')
}finally{await browser.close()}
})()
