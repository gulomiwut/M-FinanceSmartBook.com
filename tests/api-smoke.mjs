// Tests API routing and authorization against a local in-memory test double.
// It deliberately does NOT use the production database or contact OAuth providers.
import assert from 'node:assert/strict';
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
process.env.NODE_ENV='test';
process.env.PUBLIC_ORIGIN='http://localhost:18983';
process.env.ADMIN_USERNAME='Miwut';
process.env.ADMIN_PASSWORD='TestAdmin2026!';
process.env.ADMIN_RESET_VERSION='0';
const {useTestPool}=await import('../lib/db.mjs');
const {default:handler}=await import('../api/smartbook.js');

const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
const conn={
 async query(sql,args=[]){
  if(sql.startsWith('SELECT pg_advisory_xact_lock'))return {rows:[{}],rowCount:1};
  sql=sql.replace(/\s+FOR UPDATE\b/g,'').replace(/\$(\d+)/g,'?');
  if(['BEGIN','COMMIT','ROLLBACK'].includes(sql)){db.exec(sql);return {rows:[],rowCount:0};}
  const stmt=db.prepare(sql);
  if(/^SELECT\b/i.test(sql)||/\bRETURNING\b/i.test(sql)){const rows=stmt.all(...args);return {rows,rowCount:rows.length};}
  const result=stmt.run(...args);return {rows:[],rowCount:Number(result.changes)};
 },
 release(){}
};
const pool={...conn,connect:async()=>conn};useTestPool(pool);
const server=http.createServer(handler);
await new Promise(r=>server.listen(18983,r));
const base=process.env.PUBLIC_ORIGIN;
function client(){
 let cookie='';
 return async(path,method='GET',body,expected=200,origin=base)=>{
  const headers={'Content-Type':'application/json',Origin:origin};if(cookie)headers.Cookie=cookie;
  const endpoint=path.startsWith('/api/smartbook')?path:'/api/smartbook?route='+encodeURIComponent(path);
  const r=await fetch(base+endpoint,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'manual'});
  const c=r.headers.getSetCookie();if(c.length){const tok=c.find(x=>x.startsWith('mfin_dev='));if(tok)cookie=tok.split(';')[0];}
  const txt=await r.text();assert.equal(r.status,expected,path+' '+txt);return JSON.parse(txt);
 };
}
try{
 const admin=client(),a=client(),b=client(),guest=client();
 assert.deepEqual(await guest('/api/providers'),{google:false,apple:false});
 assert.equal((await guest('/api/health')).auth,'password');
 assert.equal((await guest('/api/smartbook?probe=function')).database,'not_checked');
 await guest('/api/workspace','GET',undefined,401);
 await admin('/api/auth/login','POST',{role:'admin',username:'MIWUT',password:'wrong'},401);
 await admin('/api/auth/login','POST',{role:'admin',username:'MIWUT',password:process.env.ADMIN_PASSWORD});
 await guest('/api/auth/change-password','POST',{currentPassword:'wrong',newPassword:'SafeChange2026!'},401);
 // Separate sessions: a successful change must revoke the old browser's cookie.
 const anotherAdmin=client();
 await anotherAdmin('/api/auth/login','POST',{role:'admin',username:'MIWUT',password:process.env.ADMIN_PASSWORD});
 await admin('/api/auth/change-password','POST',{currentPassword:'wrong',newPassword:'SafeChange2026!'},401);
 await admin('/api/auth/change-password','POST',{currentPassword:process.env.ADMIN_PASSWORD,newPassword:'SafeChange2026!'});
 await anotherAdmin('/api/auth/me','GET',undefined,401);
 await anotherAdmin('/api/auth/login','POST',{role:'admin',username:'MIWUT',password:process.env.ADMIN_PASSWORD},401);
 await anotherAdmin('/api/auth/login','POST',{role:'admin',username:'MIWUT',password:'SafeChange2026!'});
 assert.equal((await admin('/api/auth/me')).user.role,'admin');
 // Admin workspace persists across one-time Vercel environment recovery.
 await admin('/api/workspace','PUT',{version:0,data:{business:{name:'Admin workspace'},transactions:[]}});
 process.env.ADMIN_PASSWORD='ResetAdmin2026!';
 process.env.ADMIN_RESET_VERSION='1';
 useTestPool(pool); // simulate new function cold start; same database
 await guest('/api/health');
 await admin('/api/auth/me','GET',undefined,401);
 await admin('/api/auth/login','POST',{role:'admin',username:'MIWUT',password:'SafeChange2026!'},401);
 await admin('/api/auth/login','POST',{role:'admin',username:'MIWUT',password:'ResetAdmin2026!'});
 assert.equal((await admin('/api/workspace')).data.business.name,'Admin workspace');
 await admin('/api/auth/change-password','POST',{currentPassword:'ResetAdmin2026!',newPassword:'NewAfterReset2026!'});
 // Same version and older versions cannot override an in-app password change.
 useTestPool(pool);await guest('/api/health');
 await guest('/api/auth/login','POST',{role:'admin',username:'MIWUT',password:'ResetAdmin2026!'},401);
 process.env.ADMIN_RESET_VERSION='0';useTestPool(pool);await guest('/api/health');
 await admin('/api/auth/login','POST',{role:'admin',username:'MIWUT',password:'NewAfterReset2026!'});
 for(const [name,c] of [['popice',a],['sprinkle',b]]){
  await c('/api/auth/register','POST',{username:name,password:'Testpass2026!',email:name+'@example.test',businessName:name,ownerName:'Test',businessType:'Perdagangan'},201);
  await c('/api/auth/login','POST',{role:'user',username:name,password:'Testpass2026!'});
  await c('/api/workspace','GET',undefined,403);
  await c('/api/admin/users','GET',undefined,403);
  const {license}=await admin('/api/admin/licenses','POST',{plan:'Basic',days:30,assignedUsername:name},201);
  await c('/api/licenses/activate','POST',{code:license.code});
  const workspace={business:{name},transactions:[{id:'1',type:'sale_cash',date:'2026-12-22',amount:20000}]};
  assert.equal((await c('/api/workspace','PUT',{version:0,data:workspace})).version,1);
  await c('/api/workspace','PUT',{version:0,data:workspace},409);
  await c('/api/workspace','PUT',{version:1,data:workspace},403,'https://foreign.invalid');
 }
 assert.equal((await a('/api/workspace')).data.business.name,'popice');
 assert.equal((await b('/api/workspace')).data.business.name,'sprinkle');
 // Admin recovery is a short-lived, single-use capability, never a readable password.
 const users=(await admin('/api/admin/users')).users;
 const target=users.find(u=>u.username==='popice'),targetPath='/api/admin/users/'+target.id+'/password-reset';
 assert.ok(users.every(u=>!('password' in u)&&!('hash' in u)&&!('code' in u)));
 await guest(targetPath,'POST',{adminPassword:'NewAfterReset2026!'},401);
 await b(targetPath,'POST',{adminPassword:'NewAfterReset2026!'},403);
 await admin(targetPath,'POST',{adminPassword:'wrong-password'},401);
 const oldCode=await admin(targetPath,'POST',{adminPassword:'NewAfterReset2026!'},201);
 assert.match(oldCode.code,/^MFIN-R-[A-F0-9]{32}$/);
 assert.ok(oldCode.expiresAt>Date.now());
 const fresh=await admin(targetPath,'POST',{adminPassword:'NewAfterReset2026!'},201);
 assert.notEqual(fresh.code,oldCode.code);
 assert.notEqual(db.prepare('SELECT token_hash FROM password_resets WHERE uid=?').get(target.id).token_hash,fresh.code);
 await guest('/api/auth/recover-password','POST',{username:'popice',code:oldCode.code,newPassword:'Recovered2026!'},400);
 await guest('/api/auth/recover-password','POST',{username:'sprinkle',code:fresh.code,newPassword:'Recovered2026!'},400);
 db.prepare('UPDATE password_resets SET expires=? WHERE uid=?').run(Date.now()-1,target.id);
 await guest('/api/auth/recover-password','POST',{username:'popice',code:fresh.code,newPassword:'Recovered2026!'},400);
 const finalCode=await admin(targetPath,'POST',{adminPassword:'NewAfterReset2026!'},201);
 // Both ordinary login and the recovery dialog accept the temporary password,
 // but verification never creates a workspace-capable session.
 const recovered=client();
 const tempLogin=await recovered('/api/auth/login','POST',{role:'user',username:'popice',password:finalCode.code});
 assert.deepEqual(tempLogin,{requiresPasswordChange:true,username:'popice'});
 await recovered('/api/auth/me','GET',undefined,401);
 await recovered('/api/workspace','GET',undefined,401);
 await recovered('/api/auth/login','POST',{role:'user',username:'sprinkle',password:finalCode.code},401);
 await recovered('/api/auth/recover-password','POST',{username:'popice',code:finalCode.code,newPassword:finalCode.code},400);

 // Before use, existing password/session remains valid. When consumed, all old sessions are revoked.
 assert.equal((await a('/api/workspace')).data.business.name,'popice');
 await guest('/api/auth/recover-password','POST',{username:'popice',code:finalCode.code,newPassword:'Recovered2026!'});
 await a('/api/workspace','GET',undefined,401);
 await a('/api/auth/login','POST',{role:'user',username:'popice',password:'Testpass2026!'},401);
 await a('/api/auth/login','POST',{role:'user',username:'popice',password:'Recovered2026!'});
 assert.equal((await a('/api/workspace')).data.business.name,'popice');
 await guest('/api/auth/recover-password','POST',{username:'popice',code:finalCode.code,newPassword:'AnotherPass2026!'},400);
 assert.equal(db.prepare('SELECT count(*) AS n FROM password_resets WHERE uid=?').get(target.id).n,0);
 assert.equal(db.prepare("SELECT count(*) AS n FROM account_security_events WHERE target_uid=? AND action='password_recovery_completed'").get(target.id).n,1);
 // Other account remains unaffected.
 assert.equal((await b('/api/workspace')).data.business.name,'sprinkle');
 const {licenses}=await admin('/api/admin/licenses');
 assert.equal(licenses.length,2);assert.ok(licenses.every(x=>x.code.includes('••••')));
 await admin('/api/admin/licenses/'+licenses.find(x=>x.assignedUsername==='popice').id+'/revoke','PATCH',{});
 await a('/api/workspace','GET',undefined,403);
 // Administrator direct activation works without handing out a license code.
 const direct=client();
 await direct('/api/auth/register','POST',{username:'directumkm',password:'DirectTest2026!',email:'direct@example.test',businessName:'Direct UMKM',ownerName:'Test',businessType:'Kuliner'},201);
 assert.equal((await direct('/api/auth/login','POST',{role:'user',username:'directumkm',password:'DirectTest2026!'})).license,null);
 await direct('/api/workspace','GET',undefined,403);
 const form={plan:'Basic',days:30,assignedUsername:'directumkm',activateNow:true};
 await guest('/api/admin/licenses','POST',form,401);
 await direct('/api/admin/licenses','POST',form,403);
 await admin('/api/admin/licenses','POST',{...form,assignedUsername:''},400);
 await admin('/api/admin/licenses','POST',{...form,assignedUsername:'notregistered'},400);
 await admin('/api/admin/licenses','POST',{...form,activateNow:'true'},400);
 const created=await admin('/api/admin/licenses','POST',form,201);
 assert.equal(created.activated,true);
 assert.equal(created.license.status,'active');assert.equal(created.license.activatedBy,'directumkm');
 assert.ok(created.license.code.includes('••••'));
 const clock=await direct('/api/auth/me');
 assert.equal(clock.license.expiresAt,created.license.expiresAt);
 assert.equal(clock.license.plan,'Basic');
 assert.equal((await direct('/api/workspace')).version,0);
 const extended=await admin('/api/admin/licenses','POST',{...form,plan:'Pro',days:90},201);
 assert.equal(extended.license.expiresAt,created.license.expiresAt+90*86400000);
 assert.equal((await direct('/api/auth/me')).license.plan,'Pro');
 assert.equal((await admin('/api/admin/users')).users.find(u=>u.username==='directumkm').license.expiresAt,extended.license.expiresAt);
 // Activate an existing unused code, and ensure it cannot be reused or assigned to another UMKM.
 const old=(await admin('/api/admin/licenses','POST',{plan:'Basic',days:30,assignedUsername:'directumkm'},201)).license;
 assert.equal(old.status,'unused');
 const path='/api/admin/licenses/'+old.id+'/activate';
 await direct(path,'POST',{assignedUsername:'directumkm'},403);
 await admin(path,'POST',{assignedUsername:'sprinkle'},400);
 const activated=await admin(path,'POST',{assignedUsername:'directumkm'});
 assert.equal(activated.license.status,'active');
 assert.equal(activated.license.expiresAt,extended.license.expiresAt+30*86400000);
 await admin(path,'POST',{assignedUsername:'directumkm'},400);
 await direct('/api/licenses/activate','POST',{code:old.code},400);
 const unbound=(await admin('/api/admin/licenses','POST',{plan:'Basic',days:30,assignedUsername:''},201)).license;
 const unboundPath='/api/admin/licenses/'+unbound.id+'/activate';
 await admin(unboundPath,'POST',{},400);
 const bound=await admin(unboundPath,'POST',{assignedUsername:'directumkm'});
 assert.equal(bound.license.assignedUsername,'directumkm');
 const du=(await admin('/api/admin/users')).users.find(u=>u.username==='directumkm');
 assert.equal(du.license.expiresAt,bound.license.expiresAt);
 assert.ok(!('password' in du)&&!('code' in du)&&!('hash' in du));
 assert.equal(db.prepare("SELECT count(*) AS n FROM account_security_events WHERE target_uid=? AND action='license_activated_direct'").get(du.id).n,4);
 await admin('/api/admin/users/'+du.id,'PATCH',{status:'rejected'});
 await admin('/api/admin/licenses','POST',form,400);
 await direct('/api/workspace','GET',undefined,401);
 await b('/api/auth/logout' ,'POST',{});
 await b('/api/workspace','GET',undefined,401);
 console.log('PASS: admin login, password change, session revocation, one-time environment recovery, workspace preservation, old reset blocked, UMKM registration/login, admin-issued one-time recovery, code expiry and session revocation, direct activation, renewals, existing unused codes, account binding, temporary-login gate, licenses, data isolation, conflict, origin, logout.');
}finally{await new Promise(r=>server.close(r));db.close()}
