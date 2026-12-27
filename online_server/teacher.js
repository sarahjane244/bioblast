'use strict';
const $=id=>document.getElementById(id);
let token='';
function msg(id,value){$(id).textContent=value;}
function pendingButton(form,active){form.querySelector('button[type=submit],button').disabled=active;}
async function api(path,body,auth=true){
  const r=await fetch(path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',...(auth&&token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(90000)});
  let data;try{data=await r.json();}catch{throw Error('Server temporarily unavailable. Wait a moment and retry.');}
  if(!r.ok){if(r.status===401&&auth)signOut();throw Error(data.error||'Request failed.');}
  return data;
}
function values(form){return Object.fromEntries(new FormData(form));}
function signOut(){token='';$('login').hidden=false;$('dashboard').hidden=true;$('logout').hidden=true;$('credential').hidden=true;msg('initialPassword','');msg('credentialName','');$('students').replaceChildren();$('pending').replaceChildren();}
async function refresh(){
  msg('status','Refreshing…');
  try{const [a,b]=await Promise.all([api('/api/teacher/enrollments'),api('/api/teacher/students')]);$('pending').replaceChildren();$('students').replaceChildren();msg('pendingCount',String(a.pending.length));msg('studentCount',String(b.students.length));
  if(!a.pending.length)$('pending').textContent='No pending approvals.';
  for(const x of a.pending){
    const row=document.createElement('div');row.className='row';const name=document.createElement('span');name.textContent=x.name;
    const btn=document.createElement('button');btn.textContent='Revoke';btn.onclick=async()=>{if(!confirm('Revoke pending approval for '+x.name+'?'))return;btn.disabled=true;try{await api('/api/teacher/enrollments/revoke',{name:x.name});await refresh();}catch(e){msg('status',e.message);btn.disabled=false;}};
    row.append(name,btn);$('pending').append(row);
  }
  if(!b.students.length)$('students').textContent='No registered students yet.';
  for(const x of b.students){const row=document.createElement('div');row.className='row';const n=document.createElement('span');n.textContent=x.name;const sub=document.createElement('small');const lessons=Array.isArray(x.lessons)?x.lessons:[];sub.textContent=lessons.filter(l=>l.steps?.finish===true).length+' of 8 sessions completed'+(x.enrollmentSource==='self'?' • Self-registered (identity unverified)':x.enrollmentSource==='teacher-approved'?' • Teacher-approved':'');n.append(sub);row.append(n);$('students').append(row);}
  msg('status','Updated.');
  }catch(e){msg('status',e.message);}
}
$('loginForm').onsubmit=async e=>{e.preventDefault();const form=e.target;pendingButton(form,true);msg('loginMessage','Connecting…');try{const data=await api('/api/teacher/login',values(form),false);token=data.token;form.reset();$('login').hidden=true;$('dashboard').hidden=false;$('logout').hidden=false;await refresh();}catch(e){msg('loginMessage',e.message);}finally{pendingButton(form,false);}};
$('approveForm').onsubmit=async e=>{e.preventDefault();const form=e.target;pendingButton(form,true);msg('approveMessage','Approving…');$('credential').hidden=true;msg('initialPassword','');try{const a=await api('/api/teacher/enrollments/approve',values(form));msg('credentialName',a.name);msg('initialPassword',a.initialPassword);$('credential').hidden=false;form.reset();msg('approveMessage','Approved. Copy the password before hiding it.');await refresh();}catch(e){msg('approveMessage',e.message);}finally{pendingButton(form,false);}};
$('copyPassword').onclick=async()=>{try{await navigator.clipboard.writeText($('initialPassword').textContent);msg('approveMessage','Password copied. Share privately.');}catch{msg('approveMessage','Select and copy the password manually.');}};
$('clearPassword').onclick=()=>{$('credential').hidden=true;msg('initialPassword','');msg('credentialName','');};
$('refresh').onclick=refresh;$('logout').onclick=signOut;
$('changeForm').onsubmit=async e=>{e.preventDefault();const form=e.target;pendingButton(form,true);msg('changeMessage','Changing…');try{await api('/api/students/account/change-password',values(form),false);form.reset();msg('changeMessage','Password changed. Sign in again in the BioBlast app.');}catch(e){msg('changeMessage',e.message);}finally{pendingButton(form,false);}};

api('/api/health',undefined,false).then(x=>{if(x.enrollment==='teacher-approved')msg('modeInfo','Teacher approval is required. Confirm student identity and give each approved student an initial password privately.');else if(x.enrollment==='demo')msg('modeInfo','Demo mode: only approved fictional student names may register.');else msg('modeInfo','Students register directly in the app using their own full name and password. No advance approval is required. Self-registered identities are unverified; check them against your class roster.');}).catch(()=>{});
