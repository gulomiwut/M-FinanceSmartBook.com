// Single Vercel Node function. The browser calls this endpoint directly.
export default async function smartbook(req,res){
 try{
   const {handler}=await import('../lib/app.mjs');
   return await handler(req,res);
 }catch(e){
   console.error('SmartBook startup error:',e?.code||e?.name||'unknown');
   if(res.headersSent){res.end();return;}
   res.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
   res.end(JSON.stringify({error:'Fungsi SmartBook belum siap. Periksa file lib/, package.json, dan Runtime Logs di Vercel.',code:'STARTUP_ERROR'}));
 }
}
