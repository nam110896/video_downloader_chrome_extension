const fs=require("fs"),path=require("path"),vm=require("vm"),assert=require("assert/strict");
const dir=path.join(__dirname,"../extension");
class El {
  constructor(tag="div"){ this.tagName=tag;this.children=[];this.dataset={};this.attrs={};this.hidden=false;this.className="";this._text=""; }
  set textContent(v){this._text=String(v);this.children=[];}
  get textContent(){return this._text+this.children.map(x=>x.textContent).join(" ");}
  append(...els){for(const e of els){e.parent=this;this.children.push(e);}}
  insertBefore(e,other){e.parent=this;const i=this.children.indexOf(other);this.children.splice(Math.max(0,i),0,e);}
  replaceChildren(...els){this.children=[];this._text="";this.append(...els);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}
  setAttribute(k,v){this.attrs[k]=v;}
  querySelectorAll(sel){const match=x=>sel.startsWith(".")?x.className.split(" ").includes(sel.slice(1)):sel===x.tagName;return this.children.flatMap(x=>[...(match(x)?[x]:[]),...x.querySelectorAll(sel)]);}
  querySelector(sel){return this.querySelectorAll(sel)[0]||null;}
}
const ids={};for(const [,id] of fs.readFileSync(path.join(dir,"index.html"),"utf8").matchAll(/id="([^"]+)"/g))ids[id]=new El();
ids.panel.hidden=true;ids.enabled.checked=true;
const document={getElementById:id=>ids[id],createElement:tag=>new El(tag),activeElement:null};
const ctx=vm.createContext({document,URL,atob,console,Date,chrome:{storage:{local:{},session:{}},runtime:{getManifest:()=>({version:"1.16.1"})}}});
for(const f of ["shared.js","provider.js","tasks.js","analysis.js","subtitles.js","adapters.js","media-info.js","ui.js"]){
 let s=fs.readFileSync(path.join(dir,f),"utf8"); if(f==="ui.js")s=s.replace(/init\(\)\.catch\(fail\);\s*$/,""); vm.runInContext(s,ctx);
}
vm.runInContext(`tab={id:5,title:"Synthetic demo",url:"https://example.org/demo"}; playback={title:"Synthetic demo",player:{width:720,height:480,duration:24,playing:true,protected:false}};
items=[
{id:"hi",type:"mp4",url:"https://example.org/hi.mp4",player:{width:1920,height:1080},frame:0},
{id:"lo",type:"mp4",url:"https://example.org/lo.mp4",player:{width:854,height:480},frame:0},
{id:"audio",type:"m4a",url:"https://example.org/a.m4a",frame:0},
{id:"hls",type:"hls",url:"https://example.org/p.m3u8",frame:0,analysis:{variants:[{id:"0",width:854,height:480,bandwidth:1000000,label:"480p",audio:"separate"},{id:"1",width:1280,height:720,bandwidth:2200000,label:"720p",audio:"separate",playlistUrl:"https://example.org/720.m3u8"}],tracks:[]}}
]; prefs={preferQuality:"auto"}; render();`,ctx);
assert.match(ids.list.textContent,/1080p · MP4/);
assert.match(ids.list.textContent,/Âm thanh \(1\)/);
assert.match(ids.list.textContent,/Cao nhất công bố: 720p/);
assert.match(ids.list.textContent,/Sao chép playlist đã chọn/);
assert.equal(ids.list.querySelectorAll(".selected-quality").length,1);
vm.runInContext(`tab={id:5,title:"Restricted fixture",url:"https://www.youtube.com/watch?v=synthetic_fixture"};playback={title:"Restricted fixture",player:{width:1280,height:720,duration:30,playing:true,protected:false}}; render()`,ctx);
assert.match(ids.list.textContent,/1280 × 720/);
assert.match(ids.list.textContent,/Đã thấy trình phát video/);
assert.match(ids.list.textContent,/Mở YouTube Studio/);
assert.match(ids.list.textContent,/Hướng dẫn xem offline/);
assert.match(ids.list.textContent,/Không trích xuất URL luồng Video\/Audio/);
assert(!ids.list.textContent.includes("Sao chép playlist đã chọn"));
assert(!ids.list.textContent.includes("Tải tệp này"));
assert(ids.record.hidden);
console.log("Popup render paths with DOM stub: highest direct, audio, HLS selection, restricted metadata OK");
