import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.ogg':'audio/ogg'};
http.createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://127.0.0.1');
    const target=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/tools/preview.html':url.pathname));
    if(!target.startsWith(root+path.sep)) {res.writeHead(403).end();return;}
    const bytes=await readFile(target);res.writeHead(200,{'Content-Type':types[path.extname(target)]??'application/octet-stream'});res.end(bytes);
  }catch{res.writeHead(404).end();}
}).listen(3187,'127.0.0.1',()=>console.log('Development preview: http://127.0.0.1:3187'));
