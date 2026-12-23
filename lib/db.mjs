import { AsyncLocalStorage } from 'node:async_hooks';
import {randomBytes,randomUUID,scryptSync} from 'node:crypto';

const txStore=new AsyncLocalStorage();
let poolPromise, initPromise, testPool;
export function useTestPool(pool){
 if(process.env.NODE_ENV!=='test')throw Error('Test-only database injection');
 testPool=pool;initPromise=null;
}
async function getPool(){
 if(testPool)return testPool;
 if(!poolPromise)poolPromise=(async()=>{
  const conn=process.env.DATABASE_URL||process.env.POSTGRES_URL;
  if(!conn)throw Object.assign(Error('Database belum dikonfigurasi. Hubungkan Neon dan atur DATABASE_URL di Vercel.'),{status:503});
  const pg=(await import('pg')).default;
  pg.types.setTypeParser(20,v=>Number(v));
  const pool=new pg.Pool({connectionString:conn,max:3,idleTimeoutMillis:10000,connectionTimeoutMillis:10000,allowExitOnIdle:true});
  pool.on('error',err=>console.error('Database connection error:',err.code||err.name));
  if(process.env.VERCEL){const {attachDatabasePool}=await import('@vercel/functions');attachDatabasePool(pool);}
  return pool;
 })().catch(e=>{poolPromise=null;throw e});
 return poolPromise;
}
function positional(sql){let i=0;return sql.replace(/\?/g,()=>'$'+(++i));}
async function execute(sql,args){const conn=txStore.getStore()||await getPool();return conn.query(positional(sql),args)}
export async function query(sql,...args){return (await execute(sql,args)).rows[0]}
export async function all(sql,...args){return (await execute(sql,args)).rows}
export async function run(sql,...args){const r=await execute(sql,args);return {changes:r.rowCount}}
export async function transaction(fn){
 if(txStore.getStore())return fn();
 const client=await (await getPool()).connect();
 try{await client.query('BEGIN');const result=await txStore.run(client,fn);await client.query('COMMIT');return result;}
 catch(e){try{await client.query('ROLLBACK')}catch{}throw e}
 finally{client.release()}
}
const schema=[
 "CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT NOT NULL,email TEXT,role TEXT NOT NULL CHECK(role IN ('admin','user')),password TEXT,provider TEXT,subject TEXT,profile TEXT NOT NULL,status TEXT NOT NULL,created BIGINT NOT NULL,UNIQUE(provider,subject))",
 "CREATE UNIQUE INDEX IF NOT EXISTS mfin_username_lower ON users(lower(username))",
 "CREATE UNIQUE INDEX IF NOT EXISTS mfin_email_lower ON users(lower(email)) WHERE email IS NOT NULL",
 "CREATE UNIQUE INDEX IF NOT EXISTS mfin_single_admin ON users(role) WHERE role='admin'",
 "CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires BIGINT NOT NULL)",
 "CREATE INDEX IF NOT EXISTS mfin_sessions_uid ON sessions(uid)",
 "CREATE INDEX IF NOT EXISTS mfin_sessions_expires ON sessions(expires)",
 "CREATE TABLE IF NOT EXISTS workspaces(uid TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,data TEXT NOT NULL,version INTEGER NOT NULL)",
 "CREATE TABLE IF NOT EXISTS licenses(id TEXT PRIMARY KEY,code_hash TEXT UNIQUE NOT NULL,code_hint TEXT NOT NULL,plan TEXT NOT NULL,days INTEGER NOT NULL,assigned TEXT REFERENCES users(id) ON DELETE SET NULL,activated TEXT REFERENCES users(id) ON DELETE SET NULL,note TEXT,created BIGINT NOT NULL,activated_at BIGINT,expires BIGINT,status TEXT NOT NULL)",
 "CREATE INDEX IF NOT EXISTS mfin_licenses_activated ON licenses(activated)",
 "CREATE TABLE IF NOT EXISTS oauth(state TEXT PRIMARY KEY,provider TEXT NOT NULL,nonce TEXT NOT NULL,verifier TEXT NOT NULL,binding TEXT NOT NULL,expires BIGINT NOT NULL)",
 "CREATE TABLE IF NOT EXISTS rate_limits(key TEXT PRIMARY KEY,count INTEGER NOT NULL,expires BIGINT NOT NULL)",
 "CREATE TABLE IF NOT EXISTS mfin_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)",
 "CREATE TABLE IF NOT EXISTS password_resets(uid TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,token_hash TEXT NOT NULL,expires BIGINT NOT NULL,issued_by TEXT NOT NULL,created BIGINT NOT NULL)",
 "CREATE TABLE IF NOT EXISTS account_security_events(id TEXT PRIMARY KEY,actor_uid TEXT NOT NULL,target_uid TEXT NOT NULL,action TEXT NOT NULL,created BIGINT NOT NULL)",
];
function passwordHash(p){const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(p,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex')}
function adminPassword(){const p=process.env.ADMIN_PASSWORD;if(!p||p.length<12||p.length>256||!/[A-Za-z]/.test(p)||!/[0-9]/.test(p))throw Object.assign(Error('ADMIN_PASSWORD belum diatur atau tidak memenuhi syarat (12–256 karakter, huruf dan angka).'),{status:503});return p}
function adminUsername(){
 const u=process.env.ADMIN_USERNAME||'Miwut';
 if(!/^[a-zA-Z0-9._-]{3,32}$/.test(u))throw Object.assign(Error('ADMIN_USERNAME tidak valid.'),{status:503,code:'ADMIN_CONFIG'});
 return u;
}
function recoveryVersion(){
 const raw=process.env.ADMIN_RESET_VERSION||'0';
 if(!/^\d{1,15}$/.test(raw)||!Number.isSafeInteger(Number(raw)))throw Object.assign(Error('ADMIN_RESET_VERSION harus bilangan bulat nonnegatif.'),{status:503,code:'ADMIN_CONFIG'});
 return Number(raw);
}
async function resetAdminIfRequested(){
 // One-time, monotonically increasing server-only recovery trigger.
 // Old deployments cannot undo a completed reset; ordinary redeploys never
 // overwrite a password that has since been changed inside the application.
 const incoming=recoveryVersion();
 const prior=Number((await query("SELECT value FROM mfin_settings WHERE key='admin_reset_version'"))?.value||'0');
 if(incoming<=prior)return;
 const admin=await query("SELECT * FROM users WHERE role='admin' FOR UPDATE");
 const name=adminUsername();
 if(await query('SELECT id FROM users WHERE lower(username)=lower(?) AND id<>?',name,admin.id))
  throw Object.assign(Error('ADMIN_USERNAME sudah digunakan akun lain. Pilih username admin yang unik di Vercel.'),{status:503,code:'ADMIN_CONFIG'});
 await run("UPDATE users SET username=?,password=?,status='approved' WHERE id=?",name,passwordHash(adminPassword()),admin.id);
 await run('DELETE FROM sessions WHERE uid=?',admin.id);
 await run("INSERT INTO mfin_settings(key,value) VALUES ('admin_reset_version',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",String(incoming));
}
export async function initialize(){
 if(!initPromise)initPromise=transaction(async()=>{
  await query('SELECT pg_advisory_xact_lock(913260122)');
  for(const ddl of schema)await run(ddl);
  if(!await query("SELECT id FROM users WHERE role='admin'")){
   await run('INSERT INTO users VALUES (?,?,?,?,?,?,?,?,?,?)',randomUUID(),adminUsername(),null,'admin',passwordHash(adminPassword()),null,null,'{}','approved',Date.now());
   await run("INSERT INTO mfin_settings(key,value) VALUES ('admin_reset_version',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",String(recoveryVersion()));
  } else await resetAdminIfRequested();
  const now=Date.now();
  await run('DELETE FROM sessions WHERE expires<?',now);
  await run('DELETE FROM oauth WHERE expires<?',now);
  await run('DELETE FROM rate_limits WHERE expires<?',now);
  await run('DELETE FROM password_resets WHERE expires<?',now);
 }).catch(e=>{initPromise=null;throw e});
 return initPromise;
}
export async function rotateAdmin(){
 await initialize();await transaction(async()=>{
  await query('SELECT pg_advisory_xact_lock(913260122)');
  await run("UPDATE users SET password=? WHERE role='admin'",passwordHash(adminPassword()));
  await run("DELETE FROM sessions WHERE uid IN (SELECT id FROM users WHERE role='admin')");
 });
}
export async function closePool(){if(poolPromise)await (await poolPromise).end();}
