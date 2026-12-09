import test from "node:test";
import assert from "node:assert/strict";
import {classify, ShuffleBags, canHear, safePath, eventKind} from "../scripts/core.js";

const spell = (name, school="evo") => ({type:"spell",name,system:{school}});
test("matches named spells, schools, activity damage types and healing", () => {
  for (const [name,pool] of [["Fire Bolt","fire-bolt"],["Fireball","fireball"],["Eldritch Blast","eldritch-blast"],["Ray of Frost","cold"],["Lightning Bolt","lightning"],["Toll the Dead","toll-the-dead"],["Cure Wounds","healing"]]) assert.equal(classify(spell(name)),pool);
  assert.equal(classify(spell("Unfamiliar magic","ill")),"illusion");
  assert.equal(classify(spell("Custom ray"),{damage:{parts:[{types:new Set(["cold"])}]}}),"cold");
  assert.equal(classify(spell("Mending flesh"),{type:"heal"}),"healing");
});
test("base weapon wins over renamed display; overrides win over metadata", () => {
  const item = {type:"weapon",name:"Crossbow Breaker",system:{identifier:"great-axe",type:{baseItem:"greataxe"}}};
  assert.equal(classify(item,{type:"attack"}),"axe");
  assert.equal(classify(item,null,{greataxe:"bow"}),"bow");
  assert.equal(classify(item,null,{greataxe:"silent"}),null);
  assert.equal(classify({type:"feat",name:"Second Wind"},{type:"heal"}),null);
  assert.equal(classify({type:"feat",name:"Bite"},{type:"attack"}),"bite");
  assert.equal(classify({type:"weapon",name:"Oathbow",system:{}}),"bow");
});
test("shuffle exhausts alternatives and avoids repeats across refill", () => {
  const bags = new ShuffleBags(()=>0.4);
  const takes = Array.from({length:60},()=>bags.next("bow",["a","b","c"]));
  for(let i=0;i<takes.length;i+=3) assert.equal(new Set(takes.slice(i,i+3)).size,3);
  for(let i=1;i<takes.length;i++) assert.notEqual(takes[i-1],takes[i]);
  assert.equal(bags.next("bow",["d"]),"d");
  assert.equal(bags.next("bow",[]),null);
});
test("whispers and blind rolls do not leak audio", () => {
  const gm={id:"gm",isGM:true}, player={id:"p",isGM:false};
  assert.equal(canHear({whisper:[],blind:false},player),true);
  assert.equal(canHear({whisper:["gm"],author:{id:"q"}},player),false);
  assert.equal(canHear({whisper:["gm"],blind:true,author:{id:"p"}},player),false);
  assert.equal(canHear({whisper:["gm"],blind:true},gm),true);
  assert.equal(canHear({isContentVisible:false},gm),false);
});
test("only usage and attack messages qualify; paths stay within Foundry", () => {
  assert.equal(eventKind({type:"usage"}),"use");
  assert.equal(eventKind({flags:{dnd5e:{roll:{type:"attack"}}}}),"attack");
  assert.equal(eventKind({flags:{dnd5e:{roll:{type:"damage"}}}}),null);
  for(const path of ["../secret.ogg","https://other.example/a.ogg","//other/a.ogg","J:\\sound.mp3","a.js"]) assert.equal(safePath(path),false,path);
  assert.equal(safePath("imports/my sounds/bow.ogg"),true);
});
