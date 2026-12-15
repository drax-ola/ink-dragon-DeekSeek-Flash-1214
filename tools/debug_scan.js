const http = require('http'), fs=require('fs'), path=require('path');
const { chromium } = require('playwright-core');
const ROOT=path.resolve(__dirname,'..');
(async()=>{
 const srv=http.createServer((req,res)=>{ let p=new URL(req.url,'http://x').pathname; if(p==='/')p='/index.html'; const f=path.join(ROOT,decodeURIComponent(p)); fs.readFile(f,(e,d)=>{ if(e){res.writeHead(404);res.end();} else {const ext=path.extname(f);res.writeHead(200,{'Content-Type':ext==='.js'?'text/javascript':ext==='.html'?'text/html':'application/octet-stream','Cache-Control':'no-store'});res.end(d);} }); });
 await new Promise(r=>srv.listen(8781,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--use-angle=metal','--ignore-gpu-blocklist','--enable-gpu','--enable-zero-copy']});
 const page=await browser.newPage({viewport:{width:1280,height:720}});
 await page.addInitScript(()=>{
   window.__saveDepth = 0;
   const os = CanvasRenderingContext2D.prototype.save, or = CanvasRenderingContext2D.prototype.restore;
   CanvasRenderingContext2D.prototype.save = function(){ window.__saveDepth++; return os.apply(this, arguments); };
   CanvasRenderingContext2D.prototype.restore = function(){ window.__saveDepth--; return or.apply(this, arguments); };
 });
 await page.goto('http://127.0.0.1:8781/index.html?w=480&h=270',{waitUntil:'load'});
 await page.waitForFunction('window.__ready===true || window.__bootError', null, {timeout:120000});
 const res = await page.evaluate(async ()=>{
   const out=[]; const gl=MLApp.getGL(); const W=480,H=270;
   const base = window.__saveDepth;
   for(let i=0;i<=400;i++){
     const t=i*0.05;
     window.__saveDepth = base; // reset stack count baseline (can't pop saved states of ctx though)
     MLApp.renderAt(t);
     const d = window.__saveDepth - base;
     // sample frame via 2D readback: draw gl canvas to small 2D canvas and compute mean & max channel
     const c=document.createElement('canvas'); c.width=64; c.height=36; const x=c.getContext('2d'); x.drawImage(MLApp.getCanvas(),0,0,64,36);
     const data=x.getImageData(0,0,64,36).data; let sr=0,sg=0,sb=0,mx=0,yellow=0;
     for(let k=0;k<data.length;k+=4){ sr+=data[k]; sg+=data[k+1]; sb+=data[k+2]; const m=Math.max(data[k],data[k+1],data[k+2]); if(m>mx)mx=m; if(data[k]>235&&data[k+1]>190&&data[k+2]<160) yellow++; }
     const n=64*36; const mean=[sr/n,sg/n,sb/n];
     if (d!==0 || mean[0]>247 || mean[0]<25 || yellow>n*0.8) out.push({t:+t.toFixed(2), d, mean:mean.map(v=>Math.round(v)), yellow:+(yellow/n).toFixed(2)});
   }
   return {base, anomalies: out};
 });
 console.log(JSON.stringify(res).slice(0,3000));
 await browser.close(); srv.close();
})();
