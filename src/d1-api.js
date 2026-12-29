const origins = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);
const resources = {
  projects: ['name', 'description'],
  tasks: ['title', 'description', 'status', 'priority', 'projectId', 'dueDate'],
};
const statuses = ['todo','in_progress','done'];
const priorities = ['low','medium','high'];
class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function textField(value, name, max, required = false) {
  if (typeof value !== 'string') throw new ApiError(400, name + ': expected string');
  const s = value.trim();
  if ((required && !s) || s.length > max) throw new ApiError(400, name + ': invalid length');
  return s;
}
async function readBody(request) {
  if (!request.headers.get('Content-Type')?.includes('application/json')) throw new ApiError(415,'Expected application/json');
  let body;
  try { body = await request.json(); } catch { throw new ApiError(400,'Invalid JSON'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400,'Expected JSON object');
  return body;
}
function dateField(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ApiError(400,'Invalid dueDate');
  const d = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10) !== value) throw new ApiError(400,'Invalid dueDate');
  return value;
}
async function validate(db, resource, input) {
  const description = textField(input.description ?? '', 'description', 2000);
  if (resource === 'projects') return {name:textField(input.name,'name',100,true), description};
  const title = textField(input.title,'title',150,true);
  const status = input.status ?? 'todo', priority = input.priority ?? 'medium';
  if (!statuses.includes(status)) throw new ApiError(400,'Invalid status');
  if (!priorities.includes(priority)) throw new ApiError(400,'Invalid priority');
  const projectId = input.projectId ?? null;
  if (projectId !== null) {
    if (typeof projectId !== 'string' || !projectId) throw new ApiError(400,'Invalid projectId');
    if (!await db.prepare('SELECT id FROM projects WHERE id = ?').bind(projectId).first()) throw new ApiError(400,'Project not found');
  }
  return {title, description, status, priority, projectId, dueDate:dateField(input.dueDate)};
}
function integerParam(raw, name, min,max,fallback) {
  if(raw===null) return fallback;
  if(!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw)<min || Number(raw)>max) throw new ApiError(400,'Invalid '+name);
  return Number(raw);
}
async function listTasks(db, params) {
  const where=[], args=[];
  const status=params.get('status'), priority=params.get('priority'), q=params.get('q');
  if(status!==null){if(!statuses.includes(status))throw new ApiError(400,'Invalid status filter');where.push('status = ?');args.push(status);}
  if(priority!==null){if(!priorities.includes(priority))throw new ApiError(400,'Invalid priority filter');where.push('priority = ?');args.push(priority);}
  if(q!==null){const value=textField(q,'q',150);if(value){where.push("title LIKE ? ESCAPE '!'");args.push('%'+value.replaceAll('!','!!').replaceAll('%','!%').replaceAll('_','!_')+'%');}}
  const clause=where.length?' WHERE '+where.join(' AND '):'';
  const limit=integerParam(params.get('limit'),'limit',1,100,null);
  const offset=integerParam(params.get('offset'),'offset',0,100000,0);
  const pager=limit!==null||offset>0?' LIMIT ? OFFSET ?':'';
  const total=(await db.prepare('SELECT COUNT(*) AS n FROM tasks'+clause).bind(...args).first()).n;
  const result=await db.prepare('SELECT * FROM tasks'+clause+' ORDER BY createdAt DESC, id DESC'+pager).bind(...args,...(pager?[limit??100,offset]:[])).all();
  return {data:result.results,total};
}
async function stats(db) {
  const {results}=await db.prepare('SELECT status, COUNT(*) AS count FROM tasks GROUP BY status').all();
  const result={todo:0,in_progress:0,done:0,total:0};
  for(const r of results){result[r.status]=r.count;result.total+=r.count}
  return result;
}
async function crud(request,db,resource,id,json,headers) {
  const fields=resources[resource], method=request.method;
  if(method==='GET'&&!id){
    if(resource==='tasks')return json(await listTasks(db,new URL(request.url).searchParams));
    return json({data:(await db.prepare('SELECT * FROM projects ORDER BY createdAt DESC, id DESC').all()).results});
  }
  if(method==='GET'&&id){
    const row=await db.prepare('SELECT * FROM '+resource+' WHERE id = ?').bind(id).first();
    if(!row)throw new ApiError(404,'Not found');return json({data:row});
  }
  if(method==='POST'&&!id){
    const body=await validate(db,resource,await readBody(request)),now=new Date().toISOString();
    const columns=['id',...fields,'createdAt','updatedAt'];
    const row=await db.prepare('INSERT INTO '+resource+' ('+columns.join(', ')+') VALUES ('+columns.map(()=>'?').join(', ')+') RETURNING *').bind(crypto.randomUUID(),...fields.map(k=>body[k]),now,now).first();
    return json({data:row},201);
  }
  if(method==='PUT'&&id){
    const body=await validate(db,resource,await readBody(request));
    const row=await db.prepare('UPDATE '+resource+' SET '+fields.map(k=>k+' = ?').join(', ')+', updatedAt = ? WHERE id = ? RETURNING *').bind(...fields.map(k=>body[k]),new Date().toISOString(),id).first();
    if(!row)throw new ApiError(404,'Not found');return json({data:row});
  }
  if(method==='DELETE'&&id){
    const r=await db.prepare('DELETE FROM '+resource+' WHERE id = ?').bind(id).run();
    if(!r.meta.changes)throw new ApiError(404,'Not found');
    return new Response(null,{status:204,headers});
  }
  throw new ApiError(405,'Method not allowed');
}
export async function handleApi(request,env){
  const origin=request.headers.get('Origin'),headers=new Headers({'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin'});
  if(origins.has(origin)){headers.set('Access-Control-Allow-Origin',origin);headers.set('Access-Control-Allow-Methods','GET, POST, PUT, DELETE, OPTIONS');headers.set('Access-Control-Allow-Headers','Content-Type');}
  const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
  try{
    if(origin&&!origins.has(origin))throw new ApiError(403,'Origin not allowed');
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    const path=new URL(request.url).pathname.replace(/\/+$/,'');
    if(path==='/api/health'&&request.method==='GET'){await env.DB.prepare('SELECT 1 AS ok').first();return json({status:'ok',database:'connected'});}
    if(path==='/api/statistics'&&request.method==='GET')return json({data:await stats(env.DB)});
    if(path==='/api/stats'&&request.method==='GET'){const s=await stats(env.DB);return json({...s,progress:s.in_progress});}
    if(path==='/api/tasks/validate'&&request.method==='POST'){const input=await readBody(request);try{return json({valid:true,normalized:await validate(env.DB,'tasks',{...input,status:input.status==='progress'?'in_progress':input.status})})}catch(e){if(e instanceof ApiError)return json({error:e.message},422);throw e;}}
    const m=/^\/api\/(projects|tasks)(?:\/([^/]+))?$/.exec(path);
    if(!m)throw new ApiError(404,'Route not found');
    return await crud(request,env.DB,m[1],m[2],json,headers);
  }catch(e){if(e instanceof ApiError)return json({error:e.message},e.status);console.error(e.name);return json({error:'Internal server error'},500);}
}
