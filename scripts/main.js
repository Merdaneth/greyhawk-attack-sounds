import {ID, normalize, classify, ShuffleBags, eventKind, canHear, safePath} from "./core.js";
import {registerLibrary} from "./library.js";
import {inspectPack, uploadPack} from "./audio-pack.js";

const bags = new ShuffleBags();
let catalog = {};
let ready = false;
const heard = new Set();
const setting = key => game.settings.get(ID, key);
export const pools = () => ({...catalog, ...setting("poolOverrides")});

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
  if (!ready || !setting("enabled") || options.isImport || options.keepId) return;
  const kind = eventKind(message);
  if (!kind) return;
  const originId = message.flags?.dnd5e?.originatingMessage;
  // Usage cards already play once, even when RSR subsequently merges its rolls.
  if (kind === "attack" && originId && game.messages.get(originId)?.flags?.[ID]?.cue) return;
  const {item, activity} = resolve(message);
  if (kind === "use" && item?.type !== "spell" && activity?.type !== "attack") return;
  const pool = classify(item, activity, setting("itemOverrides"));
  const entry = pools()[pool];
  const src = entry && bags.next(pool, entry.files.filter(safePath));
  if (!src) return;
  // Selection is stored on the originating message: every recipient gets the same take.
  // Ignore any copied old cue and replace it for a fresh use.
  message.updateSource({[`flags.${ID}.cue`]: {pool, src, nonce:foundry.utils.randomID(), at:Date.now()}});
  console.debug(`${ID} | Selected ${pool}: ${src}`);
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
  for (const key of ["poolOverrides", "itemOverrides"]) game.settings.register(ID,key,{scope:"world",config:false,type:Object,default:{}});
  registerLibrary({pools, playLocal, inspectPack:()=>inspectPack(catalog), uploadPack:(files,progress)=>uploadPack(files,catalog,progress), classify:(item, activity) => classify(item, activity, setting("itemOverrides"))});
});

Hooks.once("ready", async () => {
  try {
    const response = await fetch(`modules/${ID}/sounds/catalog.json`);
    if (!response.ok) throw new Error(`Sound catalog: HTTP ${response.status}`);
    catalog = await response.json();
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
Hooks.on("createChatMessage", message => receiveCue(message));
