import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
const base='http://127.0.0.1:8787/api';
async function request(method,path,status,body,headers={}){
 const opt={method,headers:{...headers}};
 if(body!==undefined){opt.headers['Content-Type']='application/json';opt.body=typeof body==='string'?body:JSON.stringify(body)}
 const r=await fetch(base+path,opt);const raw=await r.text();
 assert.equal(r.status,status,method+' '+path+' '+raw);
 if(status===204)assert.equal(raw,'');
 return {data:raw?JSON.parse(raw):null,headers:r.headers}
}
function pass(n,text){console.log(n+'. PASS '+text)}
const stateFile='.local-check.json';
if(process.argv[2]==='before'){
 const health=(await request('GET','/health',200)).data;assert.equal(health.database,'connected');pass(1,'GET /health = 200, D1 connected');
 const name='D1 test '+randomUUID().slice(0,8);
 const p=(await request('POST','/projects',201,{name,description:'Local D1 test'})).data.data;assert.match(p.id,/^[a-f0-9-]{36}$/);pass(2,'POST /projects = 201, id='+p.id);
 assert.equal((await request('GET','/projects/'+p.id,200)).data.data.name,name);pass(3,'GET project = 200');
 const body={title:'CRUD test '+name,description:'Persistence test',status:'todo',priority:'high',projectId:p.id,dueDate:'2027-01-15'};
 const t=(await request('POST','/tasks',201,body)).data.data;assert.equal(t.projectId,p.id);pass(4,'POST /tasks = 201, id='+t.id);
 const changed=(await request('PUT','/tasks/'+t.id,200,{...body,status:'done'})).data.data;assert.equal(changed.status,'done');assert.equal(changed.createdAt,t.createdAt);pass(5,'PUT /tasks = 200, status=done');
 await request('POST','/tasks',400,{...body,title:' '});pass(7,'Blank title = 400');
 await request('POST','/tasks',400,{...body,status:'bad'});pass(8,'Invalid status = 400');
 await request('POST','/tasks',400,{...body,projectId:'nonexistent'});pass(9,'Unknown projectId = 400');
 await request('GET','/tasks/nonexistent',404);pass(10,'Unknown task = 404');
 const c=await request('OPTIONS','/tasks',204,undefined,{Origin:'http://localhost:5173','Access-Control-Request-Method':'POST'});assert.equal(c.headers.get('Access-Control-Allow-Origin'),'http://localhost:5173');pass(14,'CORS OPTIONS = 204');
 const filtered=(await request('GET','/tasks?status=done',200)).data.data;assert(filtered.some(v=>v.id===t.id)&&filtered.every(v=>v.status==='done'));await request('GET','/tasks?status=bad',400);pass(16,'Filter 200 / 400');
 const found=(await request('GET','/tasks?q='+encodeURIComponent(body.title),200)).data.data;assert.deepEqual(found.map(v=>v.id),[t.id]);pass(17,'Search = 200');
 assert.equal(changed.dueDate,body.dueDate);await request('POST','/tasks',400,{...body,dueDate:'2027-02-30'});pass(18,'Due date 200 / 400');
 const s=(await request('GET','/statistics',200)).data.data;assert.equal(s.total,s.todo+s.in_progress+s.done);pass(19,'Statistics = 200 '+JSON.stringify(s));
 const second=(await request('POST','/tasks',201,{title:'Pagination check '+name,status:'todo',priority:'low'})).data.data;
 const a=(await request('GET','/tasks?limit=1&offset=0',200)).data.data;const b=(await request('GET','/tasks?limit=1&offset=1',200)).data.data;assert(a.length===1&&b.length===1&&a[0].id!==b[0].id);await request('GET','/tasks?limit=101',400);pass(20,'Pagination 200 / 400');await request('DELETE','/tasks/'+second.id,204);
 await request('DELETE','/tasks/nonexistent',404);await request('POST','/tasks',400,'{');pass(21,'Unknown DELETE = 404, malformed JSON = 400');
 writeFileSync(stateFile,JSON.stringify({project:p.id,task:t.id,title:body.title}));console.log('Restart Worker before running the second part.');
}else{
 const {project,task,title}=JSON.parse(readFileSync(stateFile,'utf8'));
 const t=(await request('GET','/tasks/'+task,200)).data.data;
 assert.equal(t.id,task);assert.equal(t.title,title);assert.equal(t.status,'done');assert.equal(t.dueDate,'2027-01-15');pass(6,'After restart: same id='+task+', done, due date preserved');
 await request('DELETE','/projects/'+project,204);pass(11,'DELETE project = 204');
 assert.equal((await request('GET','/tasks/'+task,200)).data.data.projectId,null);pass(12,'Task remains, projectId=null');
 await request('DELETE','/tasks/'+task,204);await request('GET','/tasks/'+task,404);pass(13,'DELETE task = 204, then GET = 404');
 console.log('Persistence and removal checks passed.');
}

