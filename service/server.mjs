import http from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createClassifier} from './classifier.mjs';

export function createServer({classifier,token,origin}) {
  if(typeof token!=='string'||token.length<32)throw new Error('CLASSIFIER_TOKEN must be at least 32 characters.');
  if(!origin||new URL(origin).origin!==origin)throw new Error('Set CLASSIFIER_ORIGIN to the exact Foundry origin.');
  const expected=Buffer.from(`Bearer ${token}`);
  return http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    const reply=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
    if(req.headers.origin&&req.headers.origin!==origin)return reply(403,{error:'Origin not allowed.'});
    if(req.headers.origin===origin){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');}
    if(req.method==='OPTIONS'){res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');res.setHeader('Access-Control-Allow-Methods','POST, GET, OPTIONS');res.writeHead(204);res.end();return;}
    const supplied=Buffer.from(String(req.headers.authorization??''));
    if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return reply(401,{error:'Classifier token required.'});
    if(req.url==='/health'&&req.method==='GET')return reply(200,{ok:true,model:classifier.model,cached:classifier.count()});
    if(req.url!=='/classify'||req.method!=='POST')return reply(404,{error:'Not found.'});
    if(!String(req.headers['content-type']??'').startsWith('application/json'))return reply(415,{error:'Use application/json.'});
    try{
      let size=0;const chunks=[];
      for await(const chunk of req){size+=chunk.length;if(size>16384){reply(413,{error:'Request too large.'});return;}chunks.push(chunk);}
      let payload;
      try{payload=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return reply(400,{error:'Invalid JSON.'});}
      if(!payload?.action||typeof payload.action.name!=='string'||payload.action.name.length>160)return reply(400,{error:'An action name of up to 160 characters is required.'});
      reply(200,await classifier.classify(payload.action,{force:payload.force===true}));
    }catch(error){
      const limited=error.message==='Classifier request limit reached.';
      // Never return upstream bodies, request data, API keys or bearer tokens.
      reply(limited?429:502,{error:limited?'Classifier request limit reached.':'Classification unavailable. Check the service configuration and OpenRouter account.'});
    }
  });
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const catalog=JSON.parse(await readFile(new URL('../sounds/catalog.json',import.meta.url),'utf8'));
  const classifier=await createClassifier({apiKey:process.env.OPENROUTER_API_KEY,model:process.env.OPENROUTER_MODEL||'typesafe/jev-1.14',catalog,cacheFile:process.env.CLASSIFIER_CACHE||'./private-data/classifications.json'});
  const server=createServer({classifier,token:process.env.CLASSIFIER_TOKEN,origin:process.env.CLASSIFIER_ORIGIN});
  server.requestTimeout=10000;
  const host=process.env.CLASSIFIER_HOST||'127.0.0.1';const port=Number(process.env.CLASSIFIER_PORT||3188);
  server.listen(port,host,()=>console.info(`Sound classifier listening on ${host}:${port}; model ${classifier.model}.`));
}
