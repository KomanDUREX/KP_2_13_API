import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdir, writeFile, appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const root=resolve(import.meta.dirname,'..'),out=resolve(root,'evidence');
const base='http://127.0.0.1:8787/api',origin='http://127.0.0.1:5173';
await mkdir(out,{recursive:true});const delay=ms=>new Promise(r=>setTimeout(r,ms));
let worker,vite,chrome,socket,seq=0,targetId;const pending=new Map(),network=[],requests=new Map(),results=[];
const runlog=resolve(out,'worker-run.txt');await writeFile(runlog,'');
function start(file,args,cwd,log){const p=spawn(process.execPath,[file,...args],{cwd,windowsHide:true,env:{...process.env,WRANGLER_HIDE_BANNER:'true'},stdio:['ignore','pipe','pipe']});p.stdout.on('data',d=>appendFile(log,d).catch(()=>{}));p.stderr.on('data',d=>appendFile(log,d).catch(()=>{}));return p}
function stop(p){if(!p||p.exitCode!==null)return;try{execFileSync('taskkill',['/PID',String(p.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'})}catch{p.kill()}}
async function ready(url){for(let n=0;n<100;n++){try{if((await fetch(url)).ok)return}catch{}await delay(200)}throw Error('Server did not become ready: '+url)}
async function startWorker(){worker=start(resolve(root,'server/node_modules/wrangler/bin/wrangler.js'),['dev','--port','8787','--ip','127.0.0.1'],resolve(root,'server'),runlog);await ready(base+'/health')}
async function req(method,path,expected,data,headers={}){
 const opt={method,headers:{...headers},cache:'no-store'};
 if(data!==undefined){opt.headers['Content-Type']='application/json';opt.body=typeof data==='string'?data:JSON.stringify(data)}
 const r=await fetch(base+path,opt);const raw=await r.text();assert.equal(r.status,expected,method+' '+path+' '+raw);
 if(expected===204)assert.equal(raw,'');return {status:r.status,body:raw?JSON.parse(raw):null,headers:Object.fromEntries(r.headers)}
}
function pass(n,scenario,codes,detail){results.push({n,scenario,codes,detail});console.log(String(n).padStart(2,'0')+' PASS '+scenario+' | '+codes+' | '+detail)}
function cdp(method,params={}){return new Promise((ok,fail)=>{const id=++seq;pending.set(id,[ok,fail]);socket.send(JSON.stringify({id,method,params}))})}
async function connectChrome(){
 const profile=resolve(root,'evidence','chrome-'+randomUUID());
 chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--remote-debugging-port=9240','--remote-debugging-address=127.0.0.1','--disable-default-apps','--no-first-run','--force-light-mode','--window-size=1000,1100','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});
 for(let i=0;i<60;i++){try{const p=(await(await fetch('http://127.0.0.1:9240/json/list')).json()).find(x=>x.type==='page');targetId=p.id;socket=new WebSocket(p.webSocketDebuggerUrl);await new Promise((ok,fail)=>{socket.onopen=ok;socket.onerror=fail});break}catch{await delay(200)}}
 if(!socket||socket.readyState!==1)throw Error('Chrome debugging unavailable');
 socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const [ok,fail]=pending.get(m.id);pending.delete(m.id);m.error?fail(Error(m.error.message)):ok(m.result)}
 else if(m.method==='Network.requestWillBeSent'&&m.params.request.url.startsWith(base)){requests.set(m.params.requestId,{method:m.params.request.method,url:m.params.request.url,postData:m.params.request.postData??null})}
 else if(m.method==='Network.responseReceived'&&requests.has(m.params.requestId)){const req=requests.get(m.params.requestId);network.push({...req,status:m.params.response.status});}
 else if(m.method==='Page.javascriptDialogOpening')cdp('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{})};
 await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Network.enable');await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});await cdp('Emulation.setDeviceMetricsOverride',{width:1000,height:1100,deviceScaleFactor:1.35,mobile:false});
}
async function js(expr){const r=await cdp('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error('Browser JS: '+r.exceptionDetails.text);return r.result.value}
async function wait(expr,label){for(let i=0;i<100;i++){try{if(await js(expr))return}catch{}await delay(120)}throw Error('Timed out: '+label+' | '+(await js('document.body?.innerText'))?.slice(0,900))}
const seen=s=>wait('document.body.innerText.includes('+JSON.stringify(s)+')',s);
async function click(expr){await js('(()=>{const e='+expr+';if(!e)throw Error("missing element");e.click()})()');await delay(150)}
const byText=t=>'Array.from(document.querySelectorAll(".page-current button,.page-current a")).find(e=>e.innerText.trim()==='+JSON.stringify(t)+')';
async function set(selector,value){await js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e)throw Error("missing input");e.value='+JSON.stringify(value)+';e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}))})()')}
async function shot(name,clipHeight=1100){await delay(250);const r=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false,clip:{x:0,y:0,width:1000,height:clipHeight,scale:1}});await writeFile(resolve(out,name+'.png'),Buffer.from(r.data,'base64'));console.log('SCREEN '+name)}
async function nav(url){await cdp('Page.navigate',{url});await delay(300)}
async function scrollTo(el){await js('(()=>{const e=document.querySelector('+JSON.stringify(el)+');e?.scrollIntoView({block:"nearest"})})()');await delay(200)}
const q=s=>JSON.stringify(s);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
try {
 await startWorker();vite=start(resolve(root,'client/node_modules/vite/bin/vite.js'),['--host','127.0.0.1','--port','5173','--strictPort'],resolve(root,'client'),resolve(out,'vite-run.txt'));await ready(origin);
 const health=await req('GET','/health',200);assert.equal(health.body.database,'connected');pass(1,'GET /health','200',JSON.stringify(health.body));
 const name='TaskFlow Lab 10 '+randomUUID().slice(0,5);
 const p=(await req('POST','/projects',201,{name,description:'D1 practice'})).body.data;assert.match(p.id,uuid);pass(2,'POST /projects','201','UUID = '+p.id);
 const pr=(await req('GET','/projects/'+p.id,200)).body.data;assert.equal(pr.name,name);pass(3,'GET /projects/:id','200','name matches');
 const tBody={title:'Implement CRUD '+randomUUID().slice(0,5),description:'Test D1 persistence',status:'todo',priority:'high',projectId:p.id,dueDate:'2027-01-15'};
 const t=(await req('POST','/tasks',201,tBody)).body.data;assert.match(t.id,uuid);assert.equal(t.projectId,p.id);assert.equal(t.dueDate,tBody.dueDate);pass(4,'POST /tasks','201','projectId matches, UUID='+t.id);
 const changed=(await req('PUT','/tasks/'+t.id,200,{...tBody,status:'done'})).body.data;assert.equal(changed.status,'done');assert.equal(changed.createdAt,t.createdAt);pass(5,'PUT /tasks/:id','200','status=done, timestamps preserved');
 await connectChrome();await nav(base+'/health');await seen('connected');await shot('01-health',165);
 await nav(origin);await seen('Серверні дані');await click(byText('Серверні дані'));await seen('Оновити дані');await seen(name);await shot('02-server-page');
 await set('[aria-label="Назва проєкту"]','Навчальний проєкт');await set('[aria-label="Опис проєкту"]','Перевірка роботи D1');await click('document.querySelector("#project-form button")');await seen('Навчальний проєкт');await shot('03-project-created');
 await set('[aria-label="Назва завдання"]','Перевірка D1');await set('[aria-label="Опис завдання"]','Завдання, збережене у Worker');await set('[aria-label="Статус"]','todo');await set('[aria-label="Пріоритет"]','high');
 await js('(()=>{const e=document.querySelector("[aria-label=Проєкт]");const o=Array.from(e.options).find(o=>o.textContent==="Навчальний проєкт");e.value=o.value;e.dispatchEvent(new Event("change",{bubbles:true}))})()');
 await set('[aria-label="Дедлайн"]','2027-01-15');await click('document.querySelector("#task-form button")');await seen('Перевірка D1');await scrollTo('.task-row');await shot('04-task-created');
 await click('Array.from(document.querySelectorAll(".task-row")).find(e=>e.innerText.includes("Перевірка D1")).querySelector("button")');await set('[aria-label="Статус"]','done');await set('[aria-label="Пріоритет"]','medium');await click('document.querySelector("#task-form button")');await wait('Array.from(document.querySelectorAll(".task-row")).some(e=>e.innerText.includes("Перевірка D1")&&e.innerText.includes("done / medium"))','updated UI');await scrollTo('.task-row');await shot('05-task-updated');
 await click('Array.from(document.querySelectorAll(".project-row")).find(e=>e.innerText.includes("Навчальний проєкт")).querySelector("button")');await set('[aria-label="Назва проєкту"]','Навчальний проєкт (оновлено)');await click('document.querySelector("#project-form button")');await seen('Навчальний проєкт (оновлено)');await shot('06-project-renamed');
 await js('document.querySelector(".page-current .page-content")?.scrollTo(0,0)');
 stop(worker);await delay(600);await click(byText('Оновити дані'));await seen('Не вдалося підключитися');await shot('07-worker-stopped');pass(15,'Worker stopped; update UI','network error','Повідомлення про неможливість підключення');
 await startWorker();await click(byText('Оновити дані'));await wait('!document.body.innerText.includes("Не вдалося підключитися")','recovery');await seen('Перевірка D1');await seen('Навчальний проєкт (оновлено)');await shot('08-worker-restarted');
 const persisted=(await req('GET','/tasks',200)).body.data.find(x=>x.id===t.id);assert.equal(persisted.status,'done');pass(6,'GET /tasks after Worker restart','200','same UUID and status=done');
 await req('POST','/tasks',400,{...tBody,title:' '});pass(7,'POST blank title','400','title: invalid length');
 await req('POST','/tasks',400,{...tBody,status:'invalid'});pass(8,'POST invalid status','400','Invalid status');
 await req('POST','/tasks',400,{...tBody,projectId:'nonexistent'});pass(9,'POST nonexistent projectId','400','Project not found');
 await req('GET','/tasks/nonexistent',404);pass(10,'GET nonexistent task','404','Not found');
 const filtered=(await req('GET','/tasks?status=done',200)).body;assert(filtered.data.every(x=>x.status==='done'));assert(filtered.data.some(x=>x.id===t.id));await req('GET','/tasks?status=invalid',400);pass(16,'Status filter','200 / 400','all done, invalid status rejected');
 const searched=(await req('GET','/tasks?q='+encodeURIComponent(tBody.title),200)).body;assert.equal(searched.data.length,1);assert.equal(searched.data[0].id,t.id);pass(17,'Search title LIKE','200','matching task only');
 await req('POST','/tasks',400,{...tBody,dueDate:'2027-02-30'});assert.equal(persisted.dueDate,'2027-01-15');pass(18,'Deadline','200 / 400','valid date persisted; invalid date rejected');
 const statistics=(await req('GET','/statistics',200)).body.data;assert.equal(statistics.total,statistics.todo+statistics.in_progress+statistics.done);pass(19,'Statistics GROUP BY','200',JSON.stringify(statistics));
 const page1=(await req('GET','/tasks?limit=1&offset=0',200)).body,page2=(await req('GET','/tasks?limit=1&offset=1',200)).body;assert.equal(page1.data.length,1);assert.equal(page2.data.length,1);assert.notEqual(page1.data[0].id,page2.data[0].id);await req('GET','/tasks?limit=101',400);pass(20,'Pagination','200 / 400','distinct pages; invalid limit rejected');
 await req('DELETE','/tasks/nonexistent',404);await req('POST','/tasks',400,'{');pass(21,'Nonexistent DELETE; malformed JSON','404 / 400','both handled');
 const co=await req('OPTIONS','/tasks',204,undefined,{Origin:'http://localhost:5173','Access-Control-Request-Method':'POST'});assert.equal(co.headers['access-control-allow-origin'],'http://localhost:5173');pass(14,'CORS OPTIONS /tasks','204','Access-Control-Allow-Origin correct');
 await js('document.querySelector(".page-current .page-content")?.scrollTo(0,0)');await set('[aria-label="Фільтр статусу"]','done');await set('[aria-label="Пошук назви"]','Перевірка');await click(byText('Застосувати'));await seen('Перевірка D1');await wait('document.querySelectorAll(".task-row").length===1','filtered UI');await scrollTo('.task-row');await shot('09-filter-search-deadline');
 await set('[aria-label="Назва завдання"]',' ');await click('document.querySelector("#task-form button")');await seen('title: invalid length');await js('document.querySelector(".page-current .page-content")?.scrollTo(0,0)');await shot('10-validation-400');
 // Delete the UI project and confirm the task stays; the request is triggered by the actual UI.
 await click('Array.from(document.querySelectorAll(".project-row")).find(e=>e.innerText.includes("Навчальний проєкт (оновлено)")).querySelectorAll("button")[1]');
 await wait('Array.from(document.querySelectorAll(".task-row")).some(e=>e.innerText.includes("Перевірка D1")&&e.innerText.includes("Без проєкту"))','UI detach');await scrollTo('.task-row');await shot('11-project-deleted-task-preserved');
 await req('DELETE','/projects/'+p.id,204);pass(11,'DELETE project','204','linked task preserved');
 const detached=(await req('GET','/tasks/'+t.id,200)).body.data;assert.equal(detached.projectId,null);pass(12,'GET task after project deletion','200','projectId=null');
 await click('Array.from(document.querySelectorAll(".task-row")).find(e=>e.innerText.includes("Перевірка D1")).querySelectorAll("button")[1]');await seen('Немає завдань');await shot('12-task-deleted');
 await req('DELETE','/tasks/'+t.id,204);await req('GET','/tasks/'+t.id,404);pass(13,'DELETE task; next GET','204 / 404','deleted task absent');
 await nav(base+'/tasks/'+t.id);await seen('Not found');await shot('13-api-404',165);
 await nav(base+'/statistics');await seen('total');await shot('14-statistics',165);
 assert.equal(results.length,21);await writeFile(resolve(out,'test-results.json'),JSON.stringify(results.sort((a,b)=>a.n-b.n),null,2));await writeFile(resolve(out,'browser-network.json'),JSON.stringify(network,null,2));
 console.log('ALL 21 CHECKS PASSED (15 required + 6 additional). Chrome UI passed.');
}finally{try{socket?.close()}catch{}stop(chrome);stop(vite);stop(worker)}
