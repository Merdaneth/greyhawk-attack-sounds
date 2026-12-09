import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {ID} from "../scripts/core.js";

const hooks = new Map(), values=new Map(), played=[], messages=new Map();
globalThis.Hooks = {once:(name,fn)=>hooks.set(name,fn),on:(name,fn)=>hooks.set(name,fn)};
globalThis.game = {settings:{register:(id,key,data)=>values.set(key,data.default),registerMenu:()=>{},get:(id,key)=>values.get(key),set:async(id,key,value)=>values.set(key,value)},user:{id:"p",isGM:false},actors:new Map(),messages,modules:new Map([[ID,{}]])};
globalThis.foundry = {utils:{randomID:()=>String(Math.random())},applications:{api:{ApplicationV2:class{}}},audio:{AudioHelper:{play:async (data,broadcast)=>{played.push({data,broadcast});return {load:async()=>{},loaded:true,playing:true};}}}};
globalThis.ui = {notifications:{error:message=>{throw new Error(message);}}};
const catalog=JSON.parse(await readFile(new URL("../sounds/catalog.json",import.meta.url)));
globalThis.fetch=async ()=>({ok:true,json:async()=>catalog});
const {prepareCue, receiveCue,classifyCreatedMessage}=await import("../scripts/main.js");
hooks.get("init")(); await hooks.get("ready")();
function message(id, type="usage", itemType="weapon") {
  const item={type:itemType,name:itemType==="spell"?"Fire Bolt":"Longbow",system:{}};
  return {id,type,flags:{dnd5e:{}},whisper:[],isContentVisible:true,getAssociatedActivity:()=>({type:"attack",item}),
    updateSource(update) {for(const [path,value] of Object.entries(update)){const bits=path.split('.');let obj=this;for(const bit of bits.slice(0,-1)) obj=obj[bit]??={};obj[bits.at(-1)]=value;}}};
}
test("one synchronized cue per use; damage, linked attack and merged RSR update stay silent", () => {
  const use=message("use"); prepareCue(use); messages.set(use.id,use);
  assert.ok(use.flags[ID].cue.src.includes("bow"));
  receiveCue(use); receiveCue(use);
  assert.equal(played.length,1);
  assert.equal(played[0].broadcast,false);
  assert.equal(played[0].data.autoplay,true);
  const attack=message("attack","roll"); attack.flags.dnd5e={roll:{type:"attack"},originatingMessage:"use"};
  attack.flags[ID]={...use.flags[ID]}; prepareCue(attack); receiveCue(attack);
  assert.equal(attack.flags[ID].cue,null);
  const damage=message("damage","roll"); damage.flags={...use.flags,dnd5e:{roll:{type:"damage"}}};
  damage.flags[ID]={...use.flags[ID]}; prepareCue(damage); receiveCue(damage);
  assert.equal(played.length,1);
  hooks.get("updateChatMessage")(use,{rolls:[]});
  assert.equal(played.length,1);
  // Another client receives exactly the selected take without selecting again.
  game.user={id:"q",isGM:false};
  const remote={...use,id:"remote-simulation"}; receiveCue(remote);
  assert.equal(played.at(-1).data.src,use.flags[ID].cue.src);
});

test("AI classifies a new feature once, shares its cue on update, and remembers deliberate silence for checks",async()=>{
  values.set('aiEnabled',true);
  game.user={id:'gm',isGM:true};game.users=[{id:'gm',isGM:true,active:true}];
  globalThis.localStorage={getItem:()=> 'test-service-token-12345678901234567890'};
  globalThis.location={href:'https://pits.greyhawk.nl/game',origin:'https://pits.greyhawk.nl'};
  let requests=0;
  globalThis.fetch=async(url,options)=>{
    requests++;const body=JSON.parse(options.body);
    assert.equal(body.action.name.includes('Stone Choir')||body.action.skill==='ste',true);
    return {ok:true,json:async()=>({pool:body.action.skill?'silent':'thunder',confidence:.95,model:'typesafe/jev-1.14'})};
  };
  function candidate(id,check=false){
    const m=message(id,check?'roll':'usage','feat');
    const item={type:'feat',name:'Stone Choir',system:{description:{value:'A resonant shout shakes surrounding stone.'}}};
    m.getAssociatedActivity=()=>check?undefined:{type:'utility',name:'Shout',item};
    if(check){m.flavor='Stealth';m.flags.dnd5e.roll={type:'skill',skillId:'ste'};}
    m.update=async changes=>{m.updateSource(changes);hooks.get('updateChatMessage')(m,changes);};
    prepareCue(m);messages.set(id,m);return m;
  }
  const start=played.length;
  const first=candidate('feature-1');assert.ok(first.flags[ID].pending);
  const linked=message('linked-check','roll');linked.flags.dnd5e={roll:{type:'attack'},originatingMessage:first.id};prepareCue(linked);assert.equal(linked.flags[ID]?.pending,undefined);
  await classifyCreatedMessage(first);assert.equal(requests,1);assert.equal(played.length,start+1);assert.equal(first.flags[ID].cue.pool,'thunder');
  await classifyCreatedMessage(candidate('feature-2'));assert.equal(requests,1);assert.equal(played.length,start+2);
  await classifyCreatedMessage(candidate('check-1',true));await classifyCreatedMessage(candidate('check-2',true));
  assert.equal(requests,2);assert.equal(played.length,start+2);
  assert.ok(Object.values(values.get('classifications')).some(record=>record.pool==='silent'));
  values.set('itemOverrides',{stonechoir:'fire'});
  const manual=candidate('feature-manual');await classifyCreatedMessage(manual);assert.equal(requests,2);assert.equal(manual.flags[ID].cue.pool,'fire');
  const inactive=candidate('feature-non-gm');game.user={id:'p',isGM:false};await classifyCreatedMessage(inactive);assert.equal(requests,2);
  values.set('aiEnabled',false);values.set('itemOverrides',{});
});
test("standalone attack plays, private/stale/forged cues and imports do not", () => {
  const start=played.length;
  const attack=message("solo","roll");attack.flags.dnd5e.roll={type:"attack"};
  prepareCue(attack);receiveCue(attack);assert.equal(played.length,start+1);
  for(const [id,mutate] of [
    ["whisper",m=>{m.whisper=["gm"];}],
    ["blind",m=>{m.blind=true;}],
    ["stale",m=>{m.flags[ID].cue.at-=30000;}],
    ["forged",m=>{m.flags[ID].cue.src="imports/not-in-catalog.ogg";}],
    ["import",()=>{}]
  ]) {const m=message(id);prepareCue(m,id==="import"?{isImport:true}:{});mutate(m);receiveCue(m);}
  assert.equal(played.length,start+1);
});
