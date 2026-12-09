import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {ID} from "../scripts/core.js";

const hooks = new Map(), values=new Map(), played=[], messages=new Map();
globalThis.Hooks = {once:(name,fn)=>hooks.set(name,fn),on:(name,fn)=>hooks.set(name,fn)};
globalThis.game = {settings:{register:(id,key,data)=>values.set(key,data.default),registerMenu:()=>{},get:(id,key)=>values.get(key)},user:{id:"p",isGM:false},actors:new Map(),messages,modules:new Map([[ID,{}]])};
globalThis.foundry = {utils:{randomID:()=>String(Math.random())},applications:{api:{ApplicationV2:class{}}},audio:{AudioHelper:{play:async (data,broadcast)=>{played.push({data,broadcast});return {load:async()=>{},loaded:true,playing:true};}}}};
globalThis.ui = {notifications:{error:message=>{throw new Error(message);}}};
const catalog=JSON.parse(await readFile(new URL("../sounds/catalog.json",import.meta.url)));
globalThis.fetch=async ()=>({ok:true,json:async()=>catalog});
const {prepareCue, receiveCue}=await import("../scripts/main.js");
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
  assert.equal(hooks.has("updateChatMessage"),false);
  // Another client receives exactly the selected take without selecting again.
  game.user={id:"q",isGM:false};
  const remote={...use,id:"remote-simulation"}; receiveCue(remote);
  assert.equal(played.at(-1).data.src,use.flags[ID].cue.src);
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
