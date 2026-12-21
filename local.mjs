import http from 'node:http';
import {readFileSync} from 'node:fs';
import {handler} from './lib/app.mjs';
const page=readFileSync(new URL('./public/index.html',import.meta.url));
const port=Number(process.env.PORT||8080);
http.createServer((req,res)=>{
 if(req.method==='GET'&&req.url==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(page);return}
 handler(req,res);
}).listen(port,'127.0.0.1',()=>console.log('M-Finance SmartBook at http://localhost:'+port));
