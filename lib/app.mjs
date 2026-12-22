import {randomBytes, randomUUID, createHash, scryptSync, timingSafeEqual} from 'node:crypto';
import {query,all,run,transaction,initialize} from './db.mjs';
const env=process.env;
let origin='http://localhost:8080',originError=false;
try{
 const value=env.PUBLIC_ORIGIN||(env.VERCEL_PROJECT_PRODUCTION_URL?'https://'+env.VERCEL_PROJECT_PRODUCTION_URL:env.VERCEL_URL?'https://'+env.VERCEL_URL:'http://localhost:8080');
 const u=new URL(value);
 if(u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw Error('invalid origin');
 if(u.pathname!=='/'||u.search||u.hash||u.username||u.password)throw Error('invalid origin');
 origin=u.origin;
}catch{originError=true;}
const secure=origin.startsWith('https://');
const now=()=>Date.now(), hash=s=>createHash('sha256').update(s).digest('hex'), rand=()=>randomBytes(32).toString('base64url');

function passwordHash(p){let salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(p,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex')}
function passwordOK(p,stored){if(typeof p!=='string'||p.length>256||typeof stored!=='string')return false;const [salt,h]=stored.split(':');if(!/^[a-f0-9]{32}$/.test(salt||'')||!/^([a-f0-9]{128})$/.test(h||''))return false;return timingSafeEqual(Buffer.from(h,'hex'),scryptSync(p,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024}));}
function fail(status,msg,code=''){throw Object.assign(Error(msg),{status,code})}
function validUsername(s){return typeof s==='string'&&/^[a-zA-Z0-9._-]{3,32}$/.test(s)}
function validatePassword(s){if(typeof s!=='string'||s.length<12||s.length>256||!/[A-Za-z]/.test(s)||!/[0-9]/.test(s))fail(400,'Kata sandi 12–256 karakter dengan huruf dan angka.');if(/^MFIN-R-[A-F0-9]{32}$/i.test(s))fail(400,'Jangan gunakan kode sandi sementara sebagai kata sandi tetap.');}
function field(v,n=200){return typeof v==='string'?v.trim().slice(0,n):''}
function profile(b){const p={};for(const k of ['businessName','ownerName','businessType','phone','city','address','nib'])p[k]=field(b[k],k==='address'?500:160);if(!p.businessName||!p.ownerName||!p.businessType)fail(400,'Lengkapi nama usaha, pemilik, dan jenis usaha.');return p;}
function email(v){let s=field(v,254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))fail(400,'Alamat email tidak valid.');return s}
function publicUser(u){return {id:u.id,username:u.username,email:u.email||'',role:u.role,status:u.status,createdAt:u.created,provider:u.provider||'password',passwordLogin:!!u.password,...JSON.parse(u.profile),profileComplete:u.role==='admin'||!!JSON.parse(u.profile).businessName,cloud:true,workspaceId:'MFIN-'+u.id.slice(0,12).toUpperCase()}}
async function licenseFor(uid){return (await query("SELECT plan,activated_at AS \"activatedAt\",expires AS \"expiresAt\" FROM licenses WHERE activated=? AND status='active' AND expires>? ORDER BY expires DESC LIMIT 1",uid,now()))||null}
async function me(u){return {user:publicUser(u),license:await licenseFor(u.id)}}
// Account-row locks serialize all activations for the same UMKM, so a second
// purchase cannot discard paid time. Existing active time is preserved.
async function lockApprovedUserById(uid){
 const u=await query("SELECT * FROM users WHERE id=? AND role='user' FOR UPDATE",uid);
 if(!u||u.status!=='approved'||!publicUser(u).profileComplete)fail(400,'Pilih akun UMKM aktif dengan profil lengkap.');
 return u;
}
async function lockApprovedUserByUsername(username){
 if(!validUsername(username))fail(400,'Pilih akun UMKM untuk aktivasi langsung.');
 const u=await query("SELECT * FROM users WHERE lower(username)=lower(?) AND role='user' FOR UPDATE",username);
 if(!u||u.status!=='approved'||!publicUser(u).profileComplete)fail(400,'Akun UMKM aktif tidak ditemukan.');
 return u;
}
async function activationDates(uid,days){
 const started=now(),current=await licenseFor(uid);
 return {started,expires:Math.max(started,Number(current?.expiresAt)||0)+Number(days)*86400000};
}
async function activateExistingLicense(l,u,actor=null){
 if(!l||l.status!=='unused'||(l.assigned&&l.assigned!==u.id))fail(400,'Kode lisensi tidak berlaku, telah digunakan, atau terikat pada akun lain.');
 const {started,expires}=await activationDates(u.id,l.days);
 await run("UPDATE licenses SET status='active',assigned=?,activated=?,activated_at=?,expires=? WHERE id=?",u.id,u.id,started,expires,l.id);
 if(actor)await run('INSERT INTO account_security_events VALUES (?,?,?,?,?)',randomUUID(),actor,u.id,'license_activated_direct',started);
 return await query('SELECT * FROM licenses WHERE id=?',l.id);
}
function isTemporaryCode(p){return typeof p==='string'&&/^MFIN-R-[A-F0-9]{32}$/i.test(p);}
function resetCodeMatches(reset,code){
 return !!(reset&&Number(reset.expires)>now()&&/^[a-f0-9]{64}$/.test(reset.token_hash||'')&&timingSafeEqual(Buffer.from(hash(code.toUpperCase()),'hex'),Buffer.from(reset.token_hash,'hex')));
}

function cookies(req){const result={};for(const p of (req.headers.cookie||'').split(';')){const i=p.indexOf('=');if(i>0)result[p.slice(0,i).trim()]=p.slice(i+1).trim()}return result}
const cookieName=secure?'__Host-mfin':'mfin_dev';
function cookie(name,v,seconds,same='Lax'){return name+'='+v+'; Path=/; HttpOnly; SameSite='+same+'; Max-Age='+seconds+(secure?'; Secure':'')}
function setCookie(res,val){const prev=res.getHeader('Set-Cookie');res.setHeader('Set-Cookie',[...(Array.isArray(prev)?prev:prev?[prev]:[]),val])}
async function session(req,res,u){const old=cookies(req)[cookieName];if(old)await run('DELETE FROM sessions WHERE token=?',hash(old));const t=rand();await run('INSERT INTO sessions VALUES (?,?,?)',hash(t),u.id,now()+86400000);setCookie(res,cookie(cookieName,t,86400));}
async function user(req){const t=cookies(req)[cookieName];if(!t)return null;return await query('SELECT u.* FROM sessions s JOIN users u ON u.id=s.uid WHERE s.token=? AND s.expires>?',hash(t),now())||null}
async function auth(req,role){const u=await user(req);if(!u)fail(401,'Masuk terlebih dahulu.');if(u.status!=='approved')fail(403,'Akun tidak aktif.');if(role&&u.role!==role)fail(403,'Akses tidak diizinkan.');return u}
async function workspaceUser(req){const u=await auth(req);if(!publicUser(u).profileComplete)fail(403,'Lengkapi profil usaha.','PROFILE_REQUIRED');if(u.role==='user'&&!(await licenseFor(u.id)))fail(403,'Lisensi aktif diperlukan.','LICENSE_REQUIRED');return u}
function respond(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))}
function go(res,location){res.writeHead(303,{Location:location});res.end()}
function html(res,body,status=200){res.writeHead(status,{'Content-Type':'text/html; charset=utf-8'});res.end(body)}
function escape(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
async function body(req){
 if(req.body!==undefined){let v=req.body;if(Buffer.isBuffer(v))v=v.toString('utf8');if(typeof v==='string'){if(Buffer.byteLength(v)>4*1024*1024)fail(413,'Data terlalu besar.');try{v=req.headers['content-type']?.startsWith('application/x-www-form-urlencoded')?Object.fromEntries(new URLSearchParams(v)):JSON.parse(v||'{}')}catch{fail(400,'Format data salah.')}}if(!v||typeof v!=='object'||Array.isArray(v))fail(400,'Format data salah.');if(Buffer.byteLength(JSON.stringify(v))>4*1024*1024)fail(413,'Data terlalu besar.');return v;}
 let len=0;const chunks=[];for await(const c of req){len+=c.length;if(len>4*1024*1024)fail(413,'Data terlalu besar.');chunks.push(c)}const str=Buffer.concat(chunks).toString('utf8');try{if(req.headers['content-type']?.startsWith('application/x-www-form-urlencoded'))return Object.fromEntries(new URLSearchParams(str));const b=JSON.parse(str||'{}');if(!b||typeof b!=='object'||Array.isArray(b))throw Error();return b}catch{fail(400,'Format data salah.')}}
async function rate(req,key,max,ms=600000){
 const addr=env.VERCEL?(String(req.headers['x-vercel-forwarded-for']||req.headers['x-forwarded-for']||'').split(',')[0].trim()||req.socket.remoteAddress):req.socket.remoteAddress;
 const k=hash(key+':'+addr), t=now();
 const r=await query("INSERT INTO rate_limits (key,count,expires) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN rate_limits.expires <= ? THEN 1 ELSE rate_limits.count+1 END,expires=CASE WHEN rate_limits.expires <= ? THEN excluded.expires ELSE rate_limits.expires END RETURNING count",k,1,t+ms,t,t);
 if(r.count>max)fail(429,'Terlalu banyak percobaan. Coba lagi nanti.');
}
async function licenseView(l,full){return {id:l.id,code:full||l.code_hint,plan:l.plan,days:l.days,assignedUsername:l.assigned?(await query('SELECT username FROM users WHERE id=?',l.assigned))?.username||'':'',activatedBy:l.activated?(await query('SELECT username FROM users WHERE id=?',l.activated))?.username||'':'',note:l.note,createdAt:l.created,activatedAt:l.activated_at,expiresAt:l.expires,status:l.status}}
function validateWorkspace(data){if(!data||typeof data!=='object'||Array.isArray(data)||!Array.isArray(data.transactions)||data.transactions.length>30000||!data.business||typeof data.business!=='object')fail(400,'Format data ruang kerja tidak valid.');
 for(const t of data.transactions)if(!t||typeof t!=='object'||typeof t.id!=='string'||typeof t.type!=='string'||typeof t.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(t.date)||!Number.isFinite(Number(t.amount))||Number(t.amount)<0)fail(400,'Format transaksi tidak valid.');return data;}
export async function handler(req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
 res.setHeader('Content-Security-Policy',"default-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
 if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000');
 let p='/',m=req.method;
 try{
   const url=new URL(req.url,origin);p=url.pathname;
   if(p==='/api/smartbook'||p==='/api/smartbook.js'){
     const route=url.searchParams.get('route')??req.query?.route;
     if(route!==null&&route!==undefined&&(typeof route!=='string'||!/^\/api\/[a-zA-Z0-9/-]+$/.test(route)))fail(400,'Rute API tidak valid.','BAD_ROUTE');
     p=route||'/api/health';
   }
   if(originError)fail(503,'PUBLIC_ORIGIN tidak valid. Isi URL HTTPS produksi penuh, tanpa path.','ORIGIN_CONFIG');
   if(p==='/api/health'&&m==='GET'&&url.searchParams.get('probe')==='function')return respond(res,200,{ok:true,function:'smartbook',version:'2.6',database:'not_checked'});

   try{await initialize();}
   catch(e){
     if(e.status)throw e;
     console.error('Database init error:',e.code||e.name);
     fail(503,'Database belum dapat dihubungi. Periksa DATABASE_URL (Neon), koneksi dan Runtime Logs Vercel.','DATABASE_UNAVAILABLE');
   }
   if(!['GET','HEAD'].includes(m)&&req.headers.origin!==origin)fail(403,'Alamat aplikasi berbeda dari PUBLIC_ORIGIN. Buka domain produksi yang telah diatur di Vercel.','ORIGIN_MISMATCH');
   if(m==='GET'&&p==='/api/health')return respond(res,200,{ok:true,auth:'password',database:'connected',version:'2.6'});
   if(m==='GET'&&p==='/api/providers')return respond(res,200,{google:false,apple:false});
   let match;
   if(p==='/api/auth/register'&&m==='POST'){await rate(req,'register',15);const b=await body(req),e=email(b.email),u=field(b.username,32),pr=profile(b);if(!validUsername(u))fail(400,'Username tidak valid.');validatePassword(b.password);if(await query('SELECT id FROM users WHERE lower(username)=lower(?) OR lower(email)=lower(?)',u,e))fail(409,'Username atau email sudah terdaftar.');const id=randomUUID();await run('INSERT INTO users VALUES (?,?,?,?,?,?,?,?,?,?)',id,u,e,'user',passwordHash(b.password),null,null,JSON.stringify(pr),'approved',now());return respond(res,201,{user:publicUser(await query('SELECT * FROM users WHERE id=?',id))});}
   if(p==='/api/auth/login'&&m==='POST'){
     await rate(req,'login',30);const b=await body(req);
     const result=await transaction(async()=>{
       const u=await query('SELECT * FROM users WHERE lower(username)=lower(?) FOR UPDATE',field(b.username,32));
       const invalid=()=>fail(401,'Username, jenis akun, atau kata sandi tidak sesuai. Pilih Administrator bila Anda admin.');
       if(!u||u.role!==b.role||u.status!=='approved')invalid();
       if(passwordOK(b.password,u.password)){await session(req,res,u);return me(u);}
       // The temporary password is only a recovery capability: no workspace
       // access, no authenticated session until the owner chooses a new secret.
       if(u.role==='user'&&isTemporaryCode(b.password)){
         const reset=await query('SELECT * FROM password_resets WHERE uid=? FOR UPDATE',u.id);
         if(resetCodeMatches(reset,b.password)){
           const previous=cookies(req)[cookieName];
           if(previous)await run('DELETE FROM sessions WHERE token=?',hash(previous));
           setCookie(res,cookie(cookieName,'',0));
           return {requiresPasswordChange:true,username:u.username};
         }
       }
       invalid();
     });
     return respond(res,200,result);
   }
   if(p==='/api/auth/recover-password'&&m==='POST'){
     await rate(req,'recover-password',15);
     const b=await body(req),username=field(b.username,32),code=field(b.code,100).toUpperCase();
     validatePassword(b.newPassword);
     if(!validUsername(username)||!/^MFIN-R-[A-F0-9]{32}$/.test(code))fail(400,'Username atau kode pemulihan tidak valid atau kedaluwarsa.');
     await transaction(async()=>{
       const account=await query("SELECT * FROM users WHERE lower(username)=lower(?) AND role='user' FOR UPDATE",username);
       const reset=account?await query('SELECT * FROM password_resets WHERE uid=? FOR UPDATE',account.id):null;
       if(!account||account.status!=='approved'||!resetCodeMatches(reset,code))fail(400,'Username atau kode pemulihan tidak valid atau kedaluwarsa.');
       if(passwordOK(b.newPassword,account.password))fail(400,'Gunakan kata sandi baru yang berbeda.');
       await run('UPDATE users SET password=? WHERE id=?',passwordHash(b.newPassword),account.id);
       await run('DELETE FROM password_resets WHERE uid=?',account.id);
       await run('DELETE FROM sessions WHERE uid=?',account.id);
       await run('INSERT INTO account_security_events VALUES (?,?,?,?,?)',randomUUID(),account.id,account.id,'password_recovery_completed',now());
     });
     return respond(res,200,{ok:true,revokedOtherSessions:true});
   }
   if(p==='/api/auth/me'&&m==='GET')return respond(res,200,await me(await auth(req)));
   if(p==='/api/auth/logout'&&m==='POST'){const t=cookies(req)[cookieName];if(t)await run('DELETE FROM sessions WHERE token=?',hash(t));setCookie(res,cookie(cookieName,'',0));return respond(res,200,{ok:true})}
   if(p==='/api/auth/change-password'&&m==='POST'){
     await rate(req,'change-password',15);
     const u=await auth(req),b=await body(req);
     validatePassword(b.newPassword);
     const updated=await transaction(async()=>{
       const account=await query('SELECT * FROM users WHERE id=? FOR UPDATE',u.id);
       if(!account||account.status!=='approved')fail(403,'Akun tidak aktif.');
       // Require the current password, and never accept an administrator ID from the client.
       if(!account.password)fail(400,'Akun lama ini belum memiliki kata sandi. Hubungi pengelola untuk pemulihan.');
       if(!passwordOK(b.currentPassword,account.password))fail(401,'Kata sandi saat ini salah.');
       if(b.currentPassword===b.newPassword)fail(400,'Gunakan kata sandi baru yang berbeda.');
       const name=field(b.newUsername,32)||account.username;
       if(!validUsername(name)||await query('SELECT id FROM users WHERE lower(username)=lower(?) AND id<>?',name,account.id))fail(400,'Username tidak valid atau sudah digunakan.');
       await run('UPDATE users SET username=?,password=? WHERE id=?',name,passwordHash(b.newPassword),account.id);
       await run('DELETE FROM password_resets WHERE uid=?',account.id);
       await run('DELETE FROM sessions WHERE uid=?',account.id);
       const token=rand();await run('INSERT INTO sessions VALUES (?,?,?)',hash(token),account.id,now()+86400000);
       return {username:name,token};
     });
     setCookie(res,cookie(cookieName,updated.token,86400));
     return respond(res,200,{username:updated.username,revokedOtherSessions:true});
   }
   if(p==='/api/workspace'&&['GET','PUT'].includes(m)){
     const u=await workspaceUser(req);
     if(m==='GET'){const row=await query('SELECT * FROM workspaces WHERE uid=?',u.id);return respond(res,200,{data:row?JSON.parse(row.data):null,version:row?.version||0})}
     const b=await body(req),d=validateWorkspace(b.data);if(Buffer.byteLength(JSON.stringify(d))>4*1024*1024)fail(413,'Ruang kerja melebihi 4 MB. Ekspor cadangan dan kurangi transaksi sebelum menyimpan.');
     const version=await transaction(async()=>{const locked=await query('SELECT id,status FROM users WHERE id=? FOR UPDATE',u.id);if(!locked||locked.status!=='approved')fail(403,'Akun tidak aktif.');if(u.role==='user'&&!(await licenseFor(u.id)))fail(403,'Lisensi aktif diperlukan.','LICENSE_REQUIRED');const old=(await query('SELECT version FROM workspaces WHERE uid=?',u.id))?.version||0;if(b.version!==old)fail(409,'Data telah diperbarui perangkat lain. Ekspor cadangan sebelum memuat ulang.','VERSION_CONFLICT');await run('INSERT INTO workspaces VALUES (?,?,?) ON CONFLICT(uid) DO UPDATE SET data=excluded.data,version=excluded.version',u.id,JSON.stringify(d),old+1);return old+1});
     return respond(res,200,{version});
   }
   if(p==='/api/licenses/activate'&&m==='POST'){
     await rate(req,'activate',30);
     const user=await auth(req,'user'),b=await body(req);
     const license=await transaction(async()=>{
       const u=await lockApprovedUserById(user.id);
       const l=await query('SELECT * FROM licenses WHERE code_hash=? FOR UPDATE',hash(field(b.code,100).toUpperCase()));
       await activateExistingLicense(l,u);
       return await licenseFor(u.id);
     });
     return respond(res,200,{license});
   }
   if(p==='/api/admin/users'&&m==='GET'){
     await auth(req,'admin');
     const users=await all("SELECT * FROM users WHERE role='user'");
     const active=await all("SELECT activated,plan,activated_at,expires FROM licenses WHERE status='active' AND expires>? ORDER BY expires DESC",now());
     const current=new Map();for(const l of active){if(!current.has(l.activated))current.set(l.activated,{plan:l.plan,activatedAt:l.activated_at,expiresAt:l.expires});}
     return respond(res,200,{users:users.map(u=>({...publicUser(u),license:current.get(u.id)||null}))});
   }
   match=p.match(/^\/api\/admin\/users\/([a-f0-9-]+)\/password-reset$/);
   if(match&&m==='POST'){
     await rate(req,'admin-password-reset',12);
     const admin=await auth(req,'admin'),b=await body(req);
     const code='MFIN-R-'+randomBytes(16).toString('hex').toUpperCase(),expires=now()+30*60000;
     await transaction(async()=>{
       const verified=await query("SELECT * FROM users WHERE id=? AND role='admin' FOR UPDATE",admin.id);
       if(!verified||verified.status!=='approved'||!passwordOK(b.adminPassword,verified.password))fail(401,'Kata sandi administrator salah.');
       const target=await query("SELECT id,status FROM users WHERE id=? AND role='user' FOR UPDATE",match[1]);
       if(!target||target.status!=='approved')fail(404,'Akun UMKM aktif tidak ditemukan.');
       await run('INSERT INTO password_resets VALUES (?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET token_hash=excluded.token_hash,expires=excluded.expires,issued_by=excluded.issued_by,created=excluded.created',target.id,hash(code),expires,admin.id,now());
       await run('INSERT INTO account_security_events VALUES (?,?,?,?,?)',randomUUID(),admin.id,target.id,'password_recovery_issued',now());
     });
     // Only the issuing response contains the recovery code, not user lists or future reads.
     return respond(res,201,{code,expiresAt:expires});
   }
   match=p.match(/^\/api\/admin\/users\/([a-f0-9-]+)$/);
   if(match&&['PATCH','DELETE'].includes(m)){await auth(req,'admin');const u=await query("SELECT * FROM users WHERE id=? AND role='user'",match[1]);if(!u)fail(404,'Akun tidak ditemukan.');if(m==='DELETE'){await transaction(async()=>{await run("UPDATE licenses SET status='revoked' WHERE assigned=? OR activated=?",u.id,u.id);await run('DELETE FROM users WHERE id=?',u.id)});}else{const b=await body(req);if(!['approved','rejected'].includes(b.status))fail(400,'Status tidak valid.');await run('UPDATE users SET status=? WHERE id=?',b.status,u.id);if(b.status==='rejected'){await run('DELETE FROM sessions WHERE uid=?',u.id);await run('DELETE FROM password_resets WHERE uid=?',u.id);}}return respond(res,200,{ok:true})}
   if(p==='/api/admin/licenses'&&['GET','POST'].includes(m)){
     const admin=await auth(req,'admin');
     if(m==='GET')return respond(res,200,{licenses:await Promise.all((await all('SELECT * FROM licenses ORDER BY created DESC')).map(l=>licenseView(l)))});
     const b=await body(req);
     if(!['Basic','Pro','Enterprise','Trial'].includes(b.plan)||![30,90,180,365,730].includes(b.days))fail(400,'Paket atau durasi tidak valid.');
     if(b.activateNow!==undefined&&typeof b.activateNow!=='boolean')fail(400,'Pilihan aktivasi tidak valid.');
     const name=field(b.assignedUsername,32),direct=b.activateNow===true;
     if(direct&&!name)fail(400,'Pilih akun UMKM untuk aktivasi langsung.');
     const id=randomUUID(),code='MFIN-'+randomBytes(12).toString('hex').toUpperCase().match(/.{6}/g).join('-');
     const created=await transaction(async()=>{
       const target=name?await lockApprovedUserByUsername(name):null;
       const dates=direct?await activationDates(target.id,b.days):null;
       await run('INSERT INTO licenses VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',id,hash(code),'MFIN-••••-'+code.slice(-6),b.plan,b.days,target?.id||null,direct?target.id:null,field(b.note,500),now(),dates?.started||null,dates?.expires||null,direct?'active':'unused');
       if(direct)await run('INSERT INTO account_security_events VALUES (?,?,?,?,?)',randomUUID(),admin.id,target.id,'license_activated_direct',dates.started);
       return await query('SELECT * FROM licenses WHERE id=?',id);
     });
     // Activated codes are already consumed; only an unused issued code is shown in full.
     return respond(res,201,{license:await licenseView(created,direct?null:code),activated:direct});
   }
   match=p.match(/^\/api\/admin\/licenses\/([a-f0-9-]+)\/activate$/);
   if(match&&m==='POST'){
     const admin=await auth(req,'admin'),b=await body(req);
     const license=await transaction(async()=>{
       // Lock the account before the license row, in the same order as self activation.
       const first=await query('SELECT * FROM licenses WHERE id=?',match[1]);
       if(!first||first.status!=='unused')fail(400,'Hanya lisensi yang belum digunakan yang dapat langsung diaktifkan.');
       const name=field(b.assignedUsername,32);
       const target=first.assigned?await lockApprovedUserById(first.assigned):await lockApprovedUserByUsername(name);
       if(name&&target.username.toLowerCase()!==name.toLowerCase())fail(400,'Lisensi sudah terikat ke akun UMKM lain.');
       const locked=await query('SELECT * FROM licenses WHERE id=? FOR UPDATE',match[1]);
       return await activateExistingLicense(locked,target,admin.id);
     });
     return respond(res,200,{license:await licenseView(license)});
   }
   match=p.match(/^\/api\/admin\/licenses\/([a-f0-9-]+)\/revoke$/);
   if(match&&m==='PATCH'){await auth(req,'admin');if(!(await run("UPDATE licenses SET status='revoked' WHERE id=?",match[1])).changes)fail(404,'Lisensi tidak ditemukan.');return respond(res,200,{ok:true})}
   fail(404,'Halaman tidak ditemukan.');
 }catch(e){if(!e.status)console.error('Server error:',e.code||e.name);const status=e.status||(e.code==='23505'?409:500),message=e.status?e.message:e.code==='23505'?'Username atau email telah digunakan.':'Kesalahan server. Hubungi administrator.';if(res.headersSent){res.end();return}if(p.startsWith('/api/'))return respond(res,status,{error:message,code:e.code||''});return html(res,page('Tidak dapat melanjutkan','<p>'+escape(message)+'</p><a href="/">Kembali ke M-Finance</a>'),status)}
}
