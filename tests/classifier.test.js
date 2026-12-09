import test from 'node:test';
import assert from 'node:assert/strict';
import {ClassificationManager,describeAction,actionKey} from '../scripts/classifier.js';

const pools=()=>({fire:{},cold:{},thunder:{}});
const descriptor=describeAction({type:'feat',name:'Winter Grasp',system:{description:{value:'<p>A freezing hand of ice.</p>'}}},{type:'save',name:'Freeze'});
test('action fingerprint ignores actors and results; changed descriptions classify separately',async()=>{
  const a=describeAction({type:'feat',name:'Winter Grasp',actor:{name:'SECRET'},system:{description:{value:'<p>A freezing hand of ice.</p>'}}},{type:'save',name:'Freeze'},{rolls:[{total:20}],speaker:{alias:'SECRET'}});
  assert.equal(await actionKey(a),await actionKey(descriptor));assert.equal(JSON.stringify(a).includes('SECRET'),false);
  assert.notEqual(await actionKey({...a,description:'Fire instead'}),await actionKey(a));
});
test('concurrent cold requests share one decision, persistence survives a new manager, reclassify replaces it',async()=>{
  let cache={},count=0;
  const deps={readCache:()=>cache,writeCache:async value=>{cache=value;},pools,request:async()=>{count++;await new Promise(r=>setTimeout(r,5));return {pool:count===1?'cold':'fire',confidence:.9,model:'jev'};}};
  const manager=new ClassificationManager(deps);
  await Promise.all([manager.choose(descriptor),manager.choose(descriptor)]);assert.equal(count,1);
  const restarted=new ClassificationManager(deps);assert.equal((await restarted.choose(descriptor)).pool,'cold');assert.equal(count,1);
  assert.equal((await restarted.choose(descriptor,{force:true})).pool,'fire');assert.equal(count,2);
  const key=await actionKey(descriptor);await restarted.customize(key,'silent');assert.equal((await restarted.choose(descriptor)).pool,'silent');assert.equal(count,2);
});
test('manual edits win races and unavailable/invalid classifier results never enter the cache',async()=>{
  let cache={},finish;
  const manager=new ClassificationManager({readCache:()=>cache,writeCache:async value=>{cache=value;},pools,request:()=>new Promise(resolve=>{finish=resolve;})});
  const pending=manager.choose(descriptor);
  while(!finish)await new Promise(r=>setTimeout(r,1));
  await manager.customize(await actionKey(descriptor),'thunder');finish({pool:'cold',confidence:.9});
  assert.equal((await pending).pool,'thunder');
  const invalid=new ClassificationManager({readCache:()=>({}),writeCache:async()=>assert.fail('Must not persist invalid data'),pools,request:async()=>({pool:'https://evil/audio.mp3',confidence:.9})});
  await assert.rejects(invalid.choose(descriptor),/invalid/);
  await assert.rejects(invalid.choose(descriptor),/one minute/);
});
