import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createClassifier,OPENROUTER_ENDPOINT} from '../service/classifier.mjs';
import {createServer} from '../service/server.mjs';

test('JEV uses typed Decisions API; server cache persists, force refreshes and invalid choices fail',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'greyhawk-classifier-'));
  try{
    let calls=0,invalid=false;
    const options={apiKey:'never-expose-this-key',cacheFile:path.join(dir,'cache.json'),catalog:{cold:{label:'Cold / ice'},fire:{label:'Fire'}},fetchImpl:async(url,request)=>{
      assert.equal(url,OPENROUTER_ENDPOINT);const body=JSON.parse(request.body);
      assert.equal(body.questions.sound.type,'choice');assert.ok(body.questions.sound.criteria.silent);assert.equal(body.model,'typesafe/jev-1.14');
      calls++;return {ok:true,json:async()=>({model:'typesafe/jev-1.14',answers:{sound:{type:'choice',choice:invalid?'invalid':'cold',confidence:.98}}})};
    }};
    const first=await createClassifier(options);const action={name:'Ice ring',description:'Ice spreads across the floor'};
    await Promise.all([first.classify(action),first.classify(action)]);assert.equal(calls,1);
    const restarted=await createClassifier(options);assert.equal((await restarted.classify(action)).cached,true);assert.equal(calls,1);
    await restarted.classify(action,{force:true});assert.equal(calls,2);
    invalid=true;await assert.rejects(restarted.classify({name:'Other'}),/valid sound/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('classifier HTTP service requires authentication and allowed origin, validates requests and sanitizes errors',async()=>{
  const token='test-token-of-at-least-thirty-two-characters';
  let requests=0;
  const server=createServer({token,origin:'https://pits.greyhawk.nl',classifier:{model:'jev',count:()=>0,classify:async()=>{requests++;throw new Error('SECRET-UPSTREAM-KEY');}}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const base=`http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(base+'/health')).status,401);
    const headers={Authorization:`Bearer ${token}`,'Content-Type':'application/json'};
    assert.equal((await fetch(base+'/health',{headers})).status,200);
    assert.equal((await fetch(base+'/classify',{method:'POST',headers:{...headers,Origin:'https://evil.example'},body:'{}'})).status,403);
    assert.equal((await fetch(base+'/classify',{method:'POST',headers,body:'bad'})).status,400);
    const response=await fetch(base+'/classify',{method:'POST',headers,body:JSON.stringify({action:{name:'Test'}})});
    assert.equal(response.status,502);assert.equal((await response.text()).includes('SECRET'),false);assert.equal(requests,1);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
