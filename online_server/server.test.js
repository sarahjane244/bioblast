'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {createApi}=require('./server');
function fakeStore(){
  const records=new Map(),pending=new Map();
  return {
    health:async()=>{},
    approve:async(k,name,hash)=>{if(pending.has(k)||[...records.values()].some(x=>x.key===k))return false;pending.set(k,{name,hash});return true;},
    pending:async()=>[...pending.values()].map(x=>({name:x.name})),
    revoke:async(k)=>pending.delete(k),
    registerApproved:async(id,k,r,verify,allowSelf=false)=>{if(records.has(id)||[...records.values()].some(x=>x.key===k))return 'exists';const x=pending.get(k);if(x){if(!await verify(x.hash))return 'denied';r.name=x.name;r.enrollmentSource='teacher-approved';}else{if(!allowSelf)return 'denied';r.enrollmentSource='self';}records.set(id,{key:k,r});pending.delete(k);return 'ok';},
    register:async(id,k,r)=>{if(records.has(id)||[...records.values()].some(x=>x.key===k))return false;records.set(id,{key:k,r});return true;},
    mutateByName:async(k,fn)=>{const x=[...records].find(([,v])=>v.key===k);return fn(x?.[0],x?.[1].r);},
    mutateById:async(id,fn)=>{const out=await fn(records.get(id)?.r);if(out.remove)records.delete(id);return out;},
    list:async()=>[...records].map(([id,{r}])=>({id,name:r.name,lessons:r.lessons,changedAt:r.changedAt,receivedAt:r.receivedAt,enrollmentSource:r.enrollmentSource})),
  };
}
test('pilot API: register, cross-device sync, best score, teacher auth, deletion, restricted names',async()=>{
  const env={PILOT_MODE:'1',ENROLLMENT_MODE:'demo',TEACHER_EMAIL:'teacher@example.test',TEACHER_PASSWORD:'fictional-teacher-password',TOKEN_SECRET:crypto.randomBytes(32).toString('hex')};
  const server=await createApi(fakeStore(),env);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const call=async(path,body,token)=>{
    const res=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
    return {status:res.status,body:await res.json()};
  };
  const device=()=>crypto.randomBytes(32).toString('base64url');
  const k1=device(),k2=device(),k3=device(),studentId='local_one',name='Demo Student One',password='fictional-student-password';
  const reg=(n,id,k)=>call('/api/students/account/register',{name:n,password,studentId:id,deviceKey:k});
  const login=(n,p,k)=>call('/api/students/account/login',{name:n,password:p,deviceKey:k});
  const sync=(k,lessons)=>call('/api/students/sync',{studentId,lessons,changedAt:new Date().toISOString()},k);
  try{
    assert.equal((await call('/api/health')).status,200);
    assert.equal((await reg('Real Name','local_wrong',k1)).status,403);
    assert.equal((await reg(name,studentId,k1)).status,200);
    assert.equal((await reg(' demo  student one ','local_two',k2)).status,409);
    assert.equal((await reg('Demo Student Two','local_two',k3)).status,200);
    assert.equal((await login(name,'wrong-password-long',k2)).status,401);
    assert.equal((await sync(k3,[])).status,401);
    assert.equal((await sync(k1,[{number:1,steps:{finish:true},scoreCorrect:9,scoreTotal:10}])).status,200);
    const second=await login(name,password,k2);
    assert.equal(second.status,200);
    assert.equal(second.body.id,studentId);
    assert.equal(second.body.lessons[0].scoreCorrect,9);
    assert.equal((await sync(k2,[{number:1,steps:{learn:true},scoreCorrect:1,scoreTotal:10}])).status,200);
    assert.equal((await call('/api/teacher/students')).status,401);
    const teacher=await call('/api/teacher/login',{email:env.TEACHER_EMAIL,password:env.TEACHER_PASSWORD});
    assert.equal(teacher.status,200);
    const list=await call('/api/teacher/students',undefined,teacher.body.token);
    assert.equal(list.body.students.length,2);
    assert.equal(list.body.students[0].lessons[0].scoreCorrect,9);
    assert.equal(list.body.students[0].lessons[0].steps.finish,true);
    assert.ok(!JSON.stringify(list).includes('accountPassword'));
    const remove=(token,expectedName)=>call('/api/teacher/students/delete',{studentId,expectedName},token);
    assert.equal((await remove(k1,name)).status,401);
    assert.equal((await remove(teacher.body.token,'Wrong Name')).status,409);
    assert.equal((await remove(teacher.body.token,name)).status,200);
    assert.equal((await sync(k1,[])).status,401);
    assert.equal((await login(name,password,k2)).status,401);
    assert.equal((await call('/api/teacher/students',undefined,teacher.body.token)).body.students.length,1);
  }finally{await new Promise(r=>server.close(r));}
});

test('teacher-approved enrollment and student password rotation',async()=>{
  const env={PILOT_MODE:'1',ENROLLMENT_MODE:'approved',TEACHER_EMAIL:'teacher@example.test',TEACHER_PASSWORD:'fictional-teacher-password',TOKEN_SECRET:crypto.randomBytes(32).toString('hex')};
  const server=await createApi(fakeStore(),env);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const call=async(path,body,token)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json()};};
  const name='Example Learner',deviceKey=crypto.randomBytes(32).toString('base64url');
  const register=password=>call('/api/students/account/register',{name,password,studentId:'local_test',deviceKey});
  try{
    assert.equal((await fetch(base+'/teacher')).status,200);
    assert.equal((await fetch(base+'/teacher?utm_source=chatgpt.com')).status,200);
    assert.equal((await call('/api/health?utm_source=chatgpt.com')).status,200);
    assert.equal((await register('not-yet-approved')).status,403);
    assert.equal((await call('/api/teacher/enrollments/approve',{name})).status,401);
    const t=await call('/api/teacher/login',{email:env.TEACHER_EMAIL,password:env.TEACHER_PASSWORD});assert.equal(t.status,200);
    const a=await call('/api/teacher/enrollments/approve',{name},t.body.token);assert.equal(a.status,200);
    assert.equal((await call('/api/teacher/enrollments/approve',{name},t.body.token)).status,409);
    assert.equal((await register('incorrect-password')).status,403);
    const result=await register(a.body.initialPassword);assert.equal(result.status,200);
    assert.equal((await call('/api/teacher/enrollments',undefined,t.body.token)).body.pending.length,0);
    assert.equal((await register(a.body.initialPassword)).status,409);
    const changed=await call('/api/students/account/change-password',{name,password:a.body.initialPassword,newPassword:'new-unique-student-password'});assert.equal(changed.status,200);
    assert.equal((await call('/api/students/account/login',{name,password:a.body.initialPassword,deviceKey})).status,401);
    assert.equal((await call('/api/students/account/login',{name,password:'new-unique-student-password',deviceKey})).status,200);
  }finally{await new Promise(r=>server.close(r));}
});

test('default self-registration, existing reserved names, duplicate protection and teacher roster',async()=>{
  const env={PILOT_MODE:'1',TEACHER_EMAIL:'teacher@example.test',TEACHER_PASSWORD:'fictional-teacher-password',TOKEN_SECRET:crypto.randomBytes(32).toString('hex')};
  const server=await createApi(fakeStore(),env);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const call=async(path,body,token)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json()};};
  const device=()=>crypto.randomBytes(32).toString('base64url');
  const p='fictional-student-password',k=device(),other=device();
  const register=(name,id='local_self',password=p,deviceKey=k)=>call('/api/students/account/register',{name,studentId:id,password,deviceKey});
  try{
    assert.equal((await call('/api/health')).body.enrollment,'self-registration');
    assert.equal((await register('Demo Self Learner','local_self','short')).status,400);
    assert.equal((await register('Demo Self Learner')).status,200);
    assert.equal((await register(' demo  self learner ','local_other',p,other)).status,409);
    assert.equal((await register('Demo Other Learner','local_other',p,other)).status,200);
    assert.equal((await call('/api/students/sync',{studentId:'local_self',lessons:[{number:1,steps:{finish:true},scoreCorrect:8,scoreTotal:10}]},other)).status,401);
    assert.equal((await call('/api/students/sync',{studentId:'local_self',lessons:[{number:1,steps:{finish:true},scoreCorrect:8,scoreTotal:10}]},k)).status,200);
    assert.equal((await call('/api/teacher/students')).status,401);
    const teacher=await call('/api/teacher/login',{email:env.TEACHER_EMAIL,password:env.TEACHER_PASSWORD});
    const token=teacher.body.token;
    const reserve=await call('/api/teacher/enrollments/approve',{name:'Demo Reserved Learner'},token);
    assert.equal(reserve.status,200);
    assert.equal((await register('Demo Reserved Learner','local_reserved',p,device())).status,403);
    assert.equal((await register('Demo Reserved Learner','local_reserved',reserve.body.initialPassword,device())).status,200);
    const roster=(await call('/api/teacher/students',undefined,token)).body.students;
    assert.equal(roster.length,3);
    assert.equal(roster.find(s=>s.id==='local_self').enrollmentSource,'self');
    assert.equal(roster.find(s=>s.id==='local_self').lessons[0].scoreCorrect,8);
    assert.equal(roster.find(s=>s.id==='local_reserved').enrollmentSource,'teacher-approved');
    assert.ok(!JSON.stringify(roster).includes('accountPassword'));
    const login=await call('/api/students/account/login',{name:'Demo Self Learner',password:p,deviceKey:device()});
    assert.equal(login.status,200);
    assert.equal(login.body.lessons[0].scoreCorrect,8);
  }finally{await new Promise(r=>server.close(r));}
});
