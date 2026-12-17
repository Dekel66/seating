// שרת בדיקה מקומי (לא עולה לאוויר). מזריק לדף hook לבדיקות בלבד.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {DatabaseSync} from 'node:sqlite';
const ROOT=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..');const db=new DatabaseSync(':memory:');
const sql={exec:(q,...a)=>{const rows=db.prepare(q).all(...a.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x));return {toArray:()=>rows,rowsWritten:0}}};
const {Store}=await import(ROOT+'/lib/store.js');const worker=(await import(ROOT+'/worker.js')).default;
const MAILENV={};const store=new Store({storage:{sql}},MAILENV);
const _f=globalThis.fetch;globalThis.LAST='';globalThis.fetch=async(u,o)=>{if(String(u).includes('graph.facebook.com')){const x=String(u);if(x.includes('/messages'))return new Response(JSON.stringify({messages:[{id:'wamid.TEST'}]}));if(x.includes('message_templates'))return new Response(JSON.stringify({data:[{name:'hello_world',status:'APPROVED'}]}));return new Response(JSON.stringify({display_phone_number:'+972 50-000-0000',verified_name:'מסודרים בקליק',quality_rating:'GREEN',code_verification_status:'VERIFIED'}))}if(String(u).includes('api.brevo.com')){const b=JSON.parse(o.body);globalThis.LAST=(b.textContent||b.subject).match(/\d{6}/)[0];return new Response('{}',{status:201})}return _f(u,o)};
globalThis.VER={id:'v1-aaaa',timestamp:new Date().toISOString()};
const ASSETS={fetch:async req=>{const u=new URL(req.url);let p=path.join(ROOT,'public',u.pathname==='/'?'index.html':u.pathname==='/manager'?'manager.html':u.pathname);if(!fs.existsSync(p))return new Response('nf',{status:404});
  const ct=p.endsWith('.html')?'text/html; charset=utf-8':p.endsWith('.svg')?'image/svg+xml':p.endsWith('.png')?'image/png':'application/octet-stream';let body=fs.readFileSync(p);if(p.endsWith('index.html'))body=body.toString().replace("if(/#devpanel/.test(location.hash))","window.__ev=x=>eval(x);\nif(/#devpanel/.test(location.hash))");return new Response(body,{headers:{'content-type':ct}})}};
http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost:8791');const chunks=[];for await(const c of req)chunks.push(c);
  if(url.pathname==='/__code'){res.end(globalThis.LAST);return}
  if(url.pathname==='/__bump'){globalThis.VER={id:'v2-bbbb',timestamp:new Date().toISOString()};res.end('ok');return}
  const u=(req.headers.cookie||'').match(/u=([^;]+)/);
  const env={...MAILENV,ASSETS,STORE:{idFromName:()=>1,get:()=>({fetch:r=>store.fetch(r)})},DEV_EMAIL:u?decodeURIComponent(u[1]):'',CF_VERSION_METADATA:globalThis.VER};
  const request=new Request(url,{method:req.method,headers:req.headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)});
  const r=await worker.fetch(request,env);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
}).listen(8791,()=>console.log('up'));
