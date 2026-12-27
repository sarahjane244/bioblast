// Supervised pilot: self-registration with teacher-only roster access.
'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {promisify}=require('node:util');
const scrypt=promisify(crypto.scrypt);
const keyHash=v=>crypto.createHash('sha256').update(v).digest('hex');
const validId=v=>typeof v==='string'&&/^local_[A-Za-z0-9_-]{1,80}$/.test(v);
const validKey=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const validPassword=v=>typeof v==='string'&&v.length>=12&&v.length<=128;
const normalize=v=>typeof v==='string'?v.normalize('NFKC').trim().replace(/\s+/gu,' '):'';
const nameKey=v=>normalize(v).toLowerCase();
const validName=v=>typeof v==='string'&&v.length>=3&&v.length<=100&&v.includes(' ')&&!/[\p{Cc}\p{Cf}]/u.test(v);
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
const reply=(status,body,flags={})=>({status,body,...flags});
const error=(status,message)=>reply(status,{error:message});
const steps=['learn','explore','sim','play','finish'];
async function makePassword(p){
  const salt=crypto.randomBytes(16).toString('hex');
  return {salt,hash:(await scrypt(p,salt,32)).toString('hex')};
}
async function matchesPassword(stored,p){
  return equal(stored.hash,(await scrypt(p,stored.salt,32)).toString('hex'));
}
function deviceMatches(r,key){return !!r&&validKey(key)&&r.deviceKeyHashes.some(h=>equal(h,keyHash(key)));}
function addDevice(r,key){const h=keyHash(key);r.deviceKeyHashes=[...r.deviceKeyHashes.filter(x=>x!==h),h].slice(-20);}
function account(id,r){return {id,name:r.name,lessons:r.lessons};}
function mergeLessons(previous,submitted){
  const map=new Map();
  for(const l of [...previous,...submitted]){
    const total=Number.isInteger(l.scoreTotal)&&l.scoreTotal>0&&l.scoreTotal<=100000?l.scoreTotal:null;
    const correct=total!==null&&Number.isInteger(l.scoreCorrect)?Math.max(0,Math.min(l.scoreCorrect,total)):null;
    const old=map.get(l.number);
    const n={number:l.number,steps:Object.fromEntries(steps.map(k=>[k,l.steps?.[k]===true||old?.steps?.[k]===true])),scoreCorrect:correct,scoreTotal:correct===null?null:total};
    if(old?.scoreTotal&&(n.scoreTotal===null||old.scoreCorrect*n.scoreTotal>=n.scoreCorrect*old.scoreTotal)){
      n.scoreCorrect=old.scoreCorrect;n.scoreTotal=old.scoreTotal;
    }
    map.set(n.number,n);
  }
  return [...map.values()].sort((a,b)=>a.number-b.number);
}
async function createApi(store,env=process.env){
  const email=String(env.TEACHER_EMAIL||'').trim().toLowerCase();
  const password=env.TEACHER_PASSWORD,secret=env.TOKEN_SECRET;
  if(env.PILOT_MODE!=='1'||!email||!validPassword(password)||typeof secret!=='string'||secret.length<32)throw Error('Configure PILOT_MODE=1, TEACHER_EMAIL, TEACHER_PASSWORD (12-128), TOKEN_SECRET (32+).');
  const enrollmentMode=env.ENROLLMENT_MODE||'self';
  if(!['self','approved','demo'].includes(enrollmentMode))throw Error('Invalid ENROLLMENT_MODE');
  const allowed=new Set((env.PILOT_NAMES||'Demo Student One,Demo Student Two,Demo Student Three').split(',').map(nameKey).filter(n=>/^demo [a-z ]+$/.test(n)));
  const teacherHash=await makePassword(password),dummy=await makePassword(crypto.randomBytes(32).toString('hex'));
  const origin=env.CORS_ORIGIN||'';
  const authVersion=crypto.createHmac('sha256',secret).update(email+'\0'+password).digest('hex');
  const sign=()=>{const b=Buffer.from(JSON.stringify({role:'teacher',version:authVersion,exp:Date.now()+7*86400000})).toString('base64url');return b+'.'+crypto.createHmac('sha256',secret).update(b).digest('base64url');};
  function teacherToken(token){
    const parts=token.split('.');
    if(parts.length!==2||!equal(parts[1],crypto.createHmac('sha256',secret).update(parts[0]).digest('base64url')))return false;
    try{const x=JSON.parse(Buffer.from(parts[0],'base64url'));return x.role==='teacher'&&x.version===authVersion&&x.exp>Date.now();}catch{return false;}
  }
  const limit=new Map();
  function limited(key,max,window=60000){
    const now=Date.now();
    if(limit.size>2048)for(const [k,v] of limit)if(v.end<=now)limit.delete(k);
    if(limit.size>4096&&!limit.has(key))return true;
    const v=limit.get(key);
    if(!v||v.end<=now){limit.set(key,{count:1,end:now+window});return false;}
    return ++v.count>max;
  }
  const cors=o=>o&&(o===origin||(origin==='local'&&/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)));
  async function route(req,body,pathname){
    const key=(req.headers.authorization||'').replace(/^Bearer /,'');
    const url=pathname,method=req.method;
    if(method==='GET'&&url==='/api/health'){await store.health();return reply(200,{ok:true,pilot:true,enrollment:enrollmentMode==='approved'?'teacher-approved':enrollmentMode==='self'?'self-registration':'demo'});}
    if(method==='POST'&&url==='/api/teacher/login'){
      const ok=validPassword(body.password)&&await matchesPassword(teacherHash,body.password);
      return ok&&String(body.email||'').trim().toLowerCase()===email?reply(200,{token:sign()}):error(401,'Invalid credentials');
    }
    if(method==='POST'&&url==='/api/students/account/register'){
      const name=normalize(body.name),id=body.studentId,p=body.password,d=body.deviceKey;
      if(!validName(name)||!validId(id)||!validKey(d)||!validPassword(p))return error(400,'Enter your full name and a password of 12–128 characters');
      const r={name,accountPassword:await makePassword(p),deviceKeyHashes:[keyHash(d)],lessons:[],changedAt:null,receivedAt:null};
      if(enrollmentMode==='demo'){
        if(!allowed.has(nameKey(name)))return error(403,'Demo only: use an approved fictional name.');
        return await store.register(id,nameKey(name),r)?reply(200,account(id,r)):error(409,'This profile is already registered. Sign in.');
      }
      const result=await store.registerApproved(id,nameKey(name),r,h=>matchesPassword(h,p),enrollmentMode==='self');
      if(result==='exists')return error(409,'This name or profile is already registered. Please sign in.');
      return result==='ok'?reply(200,account(id,r)):error(403,enrollmentMode==='self'?'This name has a reserved registration password. Contact your teacher.':'Ask your teacher to approve your full name and give you an initial registration password.');
    }
    if(method==='POST'&&url==='/api/students/account/login'){
      if(!validKey(body.deviceKey)||!validPassword(body.password)||!validName(normalize(body.name)))return error(401,'Invalid name or password');
      return store.mutateByName(nameKey(body.name),async(id,r)=>{
        const ok=await matchesPassword(r?.accountPassword||dummy,body.password);
        if(!r||!ok)return error(401,'Invalid name or password');
        addDevice(r,body.deviceKey);return reply(200,account(id,r),{save:true});
      });
    }
    if(method==='POST'&&url==='/api/students/account/change-password'){
      if(!validName(normalize(body.name))||!validPassword(body.password)||!validPassword(body.newPassword)||body.password===body.newPassword)return error(400,'Enter full name and two different passwords (12–128 characters).');
      return store.mutateByName(nameKey(body.name),async(id,r)=>{
        if(!await matchesPassword(r?.accountPassword||dummy,body.password)||!r)return error(401,'Invalid name or password');
        r.accountPassword=await makePassword(body.newPassword);
        r.deviceKeyHashes=[];
        return reply(200,{ok:true},{save:true});
      });
    }
    if(method==='GET'&&url==='/api/teacher/enrollments'){
      if(!teacherToken(key))return error(401,'Teacher is not authorized');
      return reply(200,{pending:await store.pending()});
    }
    if(method==='POST'&&url==='/api/teacher/enrollments/approve'){
      if(!teacherToken(key))return error(401,'Teacher is not authorized');
      const name=normalize(body.name);
      if(!validName(name))return error(400,'Enter the student’s full name (first and last name).');
      const initialPassword=crypto.randomBytes(18).toString('base64url');
      const created=await store.approve(nameKey(name),name,await makePassword(initialPassword));
      return created?reply(200,{name,initialPassword}):error(409,'This name is already registered or approved. Revoke the pending approval first if needed.');
    }
    if(method==='POST'&&url==='/api/teacher/enrollments/revoke'){
      if(!teacherToken(key))return error(401,'Teacher is not authorized');
      const name=normalize(body.name);
      if(!validName(name))return error(400,'Invalid name');
      return await store.revoke(nameKey(name))?reply(200,{ok:true}):error(404,'Pending approval not found.');
    }
    if(method==='POST'&&url==='/api/students/register'){
      if(!validId(body.studentId)||!validKey(body.deviceKey))return error(400,'Invalid student registration');
      return store.mutateById(body.studentId,r=>r&&nameKey(r.name)===nameKey(body.name)&&deviceMatches(r,body.deviceKey)?reply(200,{ok:true}):error(409,'Sign in to your existing full-name and password account first.'));
    }
    if(method==='POST'&&url==='/api/students/sync'){
      if(!validId(body.studentId)||!validKey(key))return error(401,'Student is not authorized');
      const l=body.lessons;
      if(!Array.isArray(l)||l.length>8||l.some(x=>!x||!Number.isInteger(x.number)||x.number<1||x.number>8))return error(400,'Invalid lessons');
      return store.mutateById(body.studentId,r=>{
        if(!deviceMatches(r,key))return error(401,'Student is not authorized');
        const changed=typeof body.changedAt==='string'?body.changedAt.slice(0,50):'';
        r.lessons=mergeLessons(r.lessons,l);
        r.changedAt=r.changedAt&&r.changedAt>changed?r.changedAt:changed;
        r.receivedAt=new Date().toISOString();
        return reply(200,{ok:true},{save:true});
      });
    }
    if(method==='GET'&&url==='/api/teacher/students'){
      if(!teacherToken(key))return error(401,'Teacher is not authorized');
      return reply(200,{students:await store.list()});
    }
    if(method==='POST'&&url==='/api/teacher/students/delete'){
      if(!teacherToken(key))return error(401,'Teacher is not authorized');
      if(!validId(body.studentId)||typeof body.expectedName!=='string')return error(400,'Invalid student selection');
      return store.mutateById(body.studentId,r=>!r?error(404,'Student not found. Refresh the list.'):r.name!==body.expectedName?error(409,'Student record changed. Refresh before deleting.'):reply(200,{ok:true,deletedId:body.studentId},{remove:true}));
    }
    return error(404,'Not found');
  }
  return http.createServer(async(req,res)=>{
    const pathname=(req.url||'/').split('?')[0];
    const o=req.headers.origin||'';
    const h={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
    if(cors(o)){h['access-control-allow-origin']=o;h.vary='Origin';}
    function send(r){res.writeHead(r.status,h);res.end(JSON.stringify(r.body));}
    if(req.method==='OPTIONS'){
      if(!cors(o)){res.writeHead(403);return res.end();}
      res.writeHead(204,{...h,'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,content-type'});return res.end();
    }
    try{
      if(req.method==='GET'&&['/','/teacher','/teacher/','/teacher.js','/teacher.css'].includes(pathname)){
        const f=pathname==='/teacher.js'?'teacher.js':pathname==='/teacher.css'?'teacher.css':'teacher.html';
        const types={'teacher.js':'text/javascript; charset=utf-8','teacher.css':'text/css; charset=utf-8','teacher.html':'text/html; charset=utf-8'};
        res.writeHead(200,{...h,'content-type':types[f],'content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",'referrer-policy':'no-referrer'});
        return res.end(fs.readFileSync(path.join(__dirname,f)));
      }
      if(req.method==='POST'&&Number(req.headers['content-length'])>100000)return send(error(413,'Request too large'));
      let body={};
      if(req.method==='POST'){
        let length=0;const chunks=[];
        for await(const chunk of req){length+=chunk.length;if(length>100000)return send(error(413,'Request too large'));chunks.push(chunk);}
        try{body=JSON.parse(Buffer.concat(chunks).toString()||'{}');}catch{return send(error(400,'Invalid JSON'));}
        if(!body||typeof body!=='object'||Array.isArray(body))return send(error(400,'Invalid request body'));
      }
      if(pathname!=='/api/health'){
        const authRoute=/^\/api\/(teacher\/login|students\/account\/)/.test(pathname);
        const ip=req.socket.remoteAddress||'unknown';
        if(authRoute&&(limited('auth-global',60)||limited('auth:'+nameKey(body.name||body.email).slice(0,100),12)))return send(error(429,'Too many attempts; wait a minute'));
        if(limited('traffic:'+ip,600))return send(error(429,'Too many requests; try later'));
      }
      send(await route(req,body,pathname));
    }catch{console.error('API request failed');if(!res.headersSent)send(error(503,'Server or database unavailable. Please try again.'));else res.end();}
  });
}
async function main(){
  const url=process.env.DATABASE_URL;
  if(!url)throw Error('DATABASE_URL required; no temporary file fallback.');
  const {postgresStore}=require('./store');
  const store=postgresStore(url);
  await store.health();
  const server=await createApi(store);
  server.listen(Number(process.env.PORT||8080),'0.0.0.0',()=>console.log('BioBlast pilot API listening'));
}
if(require.main===module)main().catch(()=>{console.error('Startup failed: verify DATABASE_URL, schema and pilot configuration');process.exit(1);});
module.exports={createApi,mergeLessons};
