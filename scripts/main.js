import {ID, normalize, classify, ShuffleBags, eventKind, canHear, safePath} from "./core.js";
import {registerLibrary} from "./library.js";
import {inspectPack, uploadPack} from "./audio-pack.js";
import {ClassificationManager, describeAction, requestClassification} from "./classifier.js";

const bags = new ShuffleBags();
let catalog = {};
let ready = false;
const heard = new Set();
const processed = new Set();
let classifier;
const setting = key => game.settings.get(ID, key);
export const pools = () => ({...catalog, ...setting("poolOverrides")});
const tokenKey=()=>`${ID}:classifier-token:${game.world?.id ?? "world"}`;
const activeGM=()=>Array.from(game.users ?? []).filter(user=>user.active&&user.isGM).sort((a,b)=>a.id.localeCompare(b.id))[0];
const ownsClassifier=()=>game.user.isGM&&activeGM()?.id===game.user.id;

function assignCue(message,pool,update=false) {
  const entry=pools()[pool];
  const src=entry&&bags.next(pool,entry.files.filter(safePath));
  if(!src)return update ? {[`flags.${ID}.pending`]:null} : null;
  const changes={[`flags.${ID}.cue`]:{pool,src,nonce:foundry.utils.randomID(),at:Date.now()}};
  if(update)changes[`flags.${ID}.pending`]=null;else message.updateSource(changes);
  console.debug(`${ID} | Selected ${pool}: ${src}`);return changes;
}

function resolve(message) {
  let activity, item;
  try { activity = message.getAssociatedActivity?.(); item = activity?.item ?? message.getAssociatedItem?.(); }
  catch (error) { console.debug(`${ID} | Association fallback`, error); }
  const flags = message.flags?.dnd5e ?? {};
  activity ??= flags.activity?.uuid ? fromUuidSync(flags.activity.uuid, {strict:false}) : null;
  item ??= activity?.item ?? (flags.item?.uuid ? fromUuidSync(flags.item.uuid, {strict:false}) : null);
  if (!item) {
    const actor = message.getAssociatedActor?.() ?? game.actors.get(message.speaker?.actor);
    item = actor?.items.get(flags.item?.id);
    activity ??= item?.system.activities?.get(flags.activity?.id);
  }
  return {item, activity};
}

export function prepareCue(message, options = {}) {
  // Damage messages and duplicated cards can inherit the parent's flags.
  if (message.flags?.[ID]?.cue) message.updateSource({[`flags.${ID}.cue`]:null});
  if (message.flags?.[ID]?.pending) message.updateSource({[`flags.${ID}.pending`]:null});
  if (message.flags?.[ID]?.handled) message.updateSource({[`flags.${ID}.handled`]:false});
  if (!ready || !setting("enabled") || options.isImport || options.keepId) return;
  const kind = eventKind(message);
  if (!kind) return;
  const originId = message.flags?.dnd5e?.originatingMessage;
  // Usage cards already play once, even when RSR subsequently merges its rolls.
  if (originId && (game.messages.get(originId)?.flags?.[ID]?.cue || game.messages.get(originId)?.flags?.[ID]?.pending || game.messages.get(originId)?.flags?.[ID]?.handled)) return;
  const {item, activity} = resolve(message);
  if(kind==="check"&&!setting("classifyChecks"))return;
  message.updateSource({[`flags.${ID}.handled`]:true});
  // preCreate hooks cannot await a network request. The active GM handles cold
  // classifications after creation, then persists a cue for all visible recipients.
  if(setting("aiEnabled")&&activeGM()) {
    message.updateSource({[`flags.${ID}.pending`]:{at:Date.now()}});return;
  }
  const pool = classify(item, activity, setting("itemOverrides"));
  assignCue(message,pool);
}

export async function classifyCreatedMessage(message) {
  const pending=message.flags?.[ID]?.pending;
  if(!ready||!setting("enabled")||!setting("aiEnabled")||!ownsClassifier()||!pending||!eventKind(message)||!canHear(message,game.user)||Math.abs(Date.now()-pending.at)>20000||processed.has(message.id))return;
  processed.add(message.id);if(processed.size>2000)processed.delete(processed.values().next().value);
  const {item,activity}=resolve(message);
  const descriptor=describeAction(item,activity,message);
  let pool;
  const overrides=setting("itemOverrides");
  const identifier=normalize(item?.system?.identifier),name=normalize(item?.name||descriptor.name);
  const manual=Object.hasOwn(overrides,identifier)?overrides[identifier]:Object.hasOwn(overrides,name)?overrides[name]:undefined;
  try {
    if(manual!==undefined) {await classifier.remember(descriptor);pool=manual;}
    else pool=(await classifier.choose(descriptor)).pool;
  }catch(error){
    console.warn(`${ID} | AI matching unavailable: ${error.message}`);
    pool=classify(item,activity,overrides);
  }
  // Remember slow responses for the next use without playing an old action late.
  if(!setting("enabled")||!setting("aiEnabled")||!ownsClassifier())return;
  const changes=Date.now()-pending.at<=8000?assignCue(message,pool,true):{[`flags.${ID}.pending`]:null};
  await message.update(changes);
}

export function receiveCue(message) {
  if (!ready || !setting("enabled") || setting("muted") || !canHear(message, game.user)) return;
  const cue = message.flags?.[ID]?.cue;
  if (!cue || !safePath(cue.src) || !Number.isFinite(cue.at) || Math.abs(Date.now() - cue.at) > 20000) return;
  // A message may only request files in the GM-configured library.
  if (!pools()[cue.pool]?.files.includes(cue.src)) return;
  const key = `${message.id}:${cue.nonce}`;
  if (heard.has(key)) return;
  heard.add(key);
  if (heard.size > 2000) heard.delete(heard.values().next().value);
  void playLocal(cue.src).catch(error => console.warn(`${ID} | Unable to play ${cue.src}`, error));
}

export async function playLocal(src) {
  if (!safePath(src)) throw new Error("Choose a relative Foundry audio path.");
  const sound = await foundry.audio.AudioHelper.play({src, volume:setting("volume") * setting("personalVolume"), loop:false, autoplay:true, channel:"interface"}, false);
  if (!sound) throw new Error(`Foundry did not create an audio source for ${src}`);
  await sound.load();
  if (sound.failed) throw new Error(`Unable to load audio: ${src}`);
  console.debug(`${ID} | Audio ${src}: loaded=${sound.loaded}, playing=${sound.playing}`);
  return sound;
}

Hooks.once("init", () => {
  const register = (key, name, type, value, scope = "world", extra = {}) => game.settings.register(ID, key, {name, scope, config:true, type, default:value, ...extra});
  register("enabled", "Enable automatic attack and spell sounds", Boolean, true);
  register("volume", "Sound volume", Number, 0.55, "world", {range:{min:0,max:1,step:0.05}, hint:"Multiplied by each listener's personal volume and Foundry's Interface volume."});
  register("muted", "Mute attack sounds on this browser", Boolean, false, "client");
  register("personalVolume", "Personal attack sound volume", Number, 1, "client", {range:{min:0,max:1,step:0.05}});
  register("aiEnabled","Use cached AI sound matching",Boolean,false,"world",{hint:"Requires the private classifier service. Sends action names, descriptions and mechanics to OpenRouter through the active GM. Manual overrides take priority."});
  register("classifyChecks","Include ability, skill, tool and saving-throw checks",Boolean,true,"world",{hint:"The AI may intentionally choose Silent when the library has no suitable sound."});
  register("classifierEndpoint","Classifier service URL",String,"/sound-classifier/classify");
  for (const key of ["poolOverrides", "itemOverrides", "classifications"]) game.settings.register(ID,key,{scope:"world",config:false,type:Object,default:{}});
  registerLibrary({pools, playLocal, inspectPack:()=>inspectPack(catalog), uploadPack:(files,progress)=>uploadPack(files,catalog,progress),
    ai:{recent:()=>classifier?[...classifier.recent.entries()].reverse():[],records:()=>setting("classifications"),
      customize:(key,pool)=>classifier.customize(key,pool),reclassify:async key=>{
        const descriptor=classifier.recent.get(key);if(!descriptor)throw new Error("Use this action once to make its description available.");
        return classifier.choose(descriptor,{force:true});
      },saveToken:value=>{if(!game.user.isGM)throw new Error("GM only");if(value.trim())localStorage.setItem(tokenKey(),value.trim());else localStorage.removeItem(tokenKey());},
      hasToken:()=>game.user.isGM&&!!localStorage.getItem(tokenKey())},
    classify:(item, activity) => classify(item, activity, setting("itemOverrides"))});
});

Hooks.once("ready", async () => {
  try {
    const response = await fetch(`modules/${ID}/sounds/catalog.json`);
    if (!response.ok) throw new Error(`Sound catalog: HTTP ${response.status}`);
    catalog = await response.json();
    classifier=new ClassificationManager({readCache:()=>setting("classifications"),writeCache:value=>game.settings.set(ID,"classifications",value),pools,
      request:(descriptor,options)=>requestClassification(setting("classifierEndpoint"),localStorage.getItem(tokenKey()),descriptor,options)});
    if(game.user.isGM) {
      const recentKey=`${ID}:recent:${game.world?.id ?? "world"}`;
      try {for(const [key,value] of JSON.parse(localStorage.getItem(recentKey)||"[]").slice(-200))classifier.recent.set(key,value);}catch{}
      classifier.onSeen=recent=>{try{localStorage.setItem(recentKey,JSON.stringify([...recent.entries()]));}catch{}};
    }
    ready = true;
    const api = {pools, preview: async pool => {
      const entry = pools()[pool];
      if (!entry?.files.length) throw new Error(`Unknown or empty pool: ${pool}`);
      return playLocal(bags.next(`preview:${pool}`, entry.files));
    }, classify, normalize};
    game.modules.get(ID).api = api;
    console.info(`${ID} | Ready: ${Object.keys(catalog).length} sound pools.`);
  } catch (error) {
    console.error(`${ID} | Startup failed`, error);
    ui.notifications.error("Greyhawk Attack Sounds: sound catalog missing. Reinstall the module.");
  }
});

// These callbacks are synchronous and never cancel or modify rolls or consumption.
Hooks.on("preCreateChatMessage", (message, data, options) => {
  try { prepareCue(message, options); } catch (error) { console.warn(`${ID} | Cue selection failed`, error); }
});
Hooks.on("createChatMessage", message => {
  receiveCue(message);
  void classifyCreatedMessage(message).catch(error=>console.warn(`${ID} | Could not persist AI cue: ${error.message}`));
});
Hooks.on("updateChatMessage", (message,changes) => {
  if(changes.flags?.[ID]?.cue || Object.hasOwn(changes,`flags.${ID}.cue`))receiveCue(message);
});
