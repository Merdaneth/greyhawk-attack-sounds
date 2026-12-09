import test from "node:test";
import assert from "node:assert/strict";
import {AUDIO_ROOT, expectedNames, inspectPack, uploadPack} from "../scripts/audio-pack.js";

const catalog={bow:{files:[`${AUDIO_ROOT}/bow-1.ogg`,`${AUDIO_ROOT}/bow-2.ogg`]},other:{files:[`${AUDIO_ROOT}/bow-1.ogg`]}};
let exists=false, present=new Set(), calls=[], fail=false;
globalThis.game={user:{isGM:true}};
globalThis.foundry={applications:{apps:{FilePicker:{implementation:{
  browse:async(source,path)=>path ? {files:[...present].map(name=>`${AUDIO_ROOT}/${name}`)} : {dirs:exists?[AUDIO_ROOT]:[]},
  createDirectory:async(source,path)=>{assert.equal(path,AUDIO_ROOT);exists=true;calls.push('mkdir');},
  upload:async(source,path,file,body,options)=>{
    assert.equal(source,'data');assert.equal(path,AUDIO_ROOT);assert.equal(options.notify,false);
    calls.push(file.name);
    if(fail&&file.name==='bow-2.ogg') return {error:'failed'};
    present.add(file.name);return {path:`${AUDIO_ROOT}/${file.name}`};
  }
}}}}};
const files=[{name:'bow-1.ogg',size:100},{name:'bow-2.ogg',size:100}];
test('uploads to persistent data folder, deduplicates expected assets, verifies count and skips existing',async()=>{
  assert.equal(expectedNames(catalog).size,2);
  assert.deepEqual((await inspectPack(catalog)).missing,['bow-1.ogg','bow-2.ogg']);
  const progress=[];
  const result=await uploadPack(files,catalog,p=>progress.push(p));
  assert.equal(result.installed,2);assert.equal(result.uploaded,2);assert.equal(progress.length,2);
  assert.deepEqual(calls,['mkdir','bow-1.ogg','bow-2.ogg']);
  calls=[];
  assert.equal((await uploadPack(files,catalog)).skipped,2);
  assert.deepEqual(calls,[]);
});
test('partial failure resumes safely and input validation rejects unexpected files before uploading',async()=>{
  present=new Set();calls=[];fail=true;
  await assert.rejects(uploadPack(files,catalog),/Upload failed/);
  assert.deepEqual([...present],['bow-1.ogg']);
  fail=false;calls=[];
  const result=await uploadPack(files,catalog);
  assert.equal(result.installed,2);assert.equal(result.skipped,1);assert.deepEqual(calls,['bow-2.ogg']);
  calls=[];
  await assert.rejects(uploadPack([{name:'../secret.ogg',size:10}],catalog),/original OGG/);
  await assert.rejects(uploadPack([...files,files[0]],catalog),/duplicate/);
  assert.deepEqual(calls,[]);
  game.user.isGM=false;
  await assert.rejects(uploadPack(files,catalog),/Only a GM/);
  await assert.rejects(inspectPack(catalog),/Only a GM/);
});
