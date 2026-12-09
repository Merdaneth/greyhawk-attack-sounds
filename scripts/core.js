export const ID = "greyhawk-attack-sounds";
export const normalize = value => String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");

export function classify(item, activity, overrides = {}) {
  if (!item) return null;
  const identifier = normalize(item.system?.identifier);
  const name = normalize(item.name);
  const override = Object.hasOwn(overrides,identifier) ? overrides[identifier] : Object.hasOwn(overrides,name) ? overrides[name] : undefined;
  if (override !== undefined) return override === "silent" ? null : override;
  const system = item.system ?? {};
  const attack = activity?.type === "attack";
  const spell = item.type === "spell" || activity?.isSpell === true;
  const text = `${identifier} ${name} ${normalize(activity?.name)}`;
  if (spell) {
    for (const [pattern, pool] of [
      [/eldritchblast/, "eldritch-blast"], [/magicmissile/, "magic-missile"],
      [/firebolt|scorchingray/, "fire-bolt"], [/fireball|meteor/, "fireball"],
      [/burninghands|dragon.*breath|walloffire|flamestrike/, "fire"],
      [/rayoffrost|ice|cold|frost|sleet|snow|freez/, "cold"],
      [/lightning|shocking|witchbolt|chainlightning/, "lightning"],
      [/thunder|shatter|booming/, "thunder"], [/acid|poison/, "acid"],
      [/curewounds|healing|heal$|restoration|revivify/, "healing"],
      [/tollthedead/, "toll-the-dead"], [/hideouslaughter/, "laughter"],
      [/sacredflame|guidingbolt|sunbeam|radiance|spiritguardians/, "radiant"]
    ]) if (pattern.test(text)) return pool;
    const parts = activity?.damage?.parts ?? [];
    const types = parts.flatMap(part => Array.from(part.types ?? []));
    const elemental = {fire:"fire", cold:"cold", lightning:"lightning", thunder:"thunder", acid:"acid", poison:"acid", radiant:"radiant", necrotic:"necromancy", psychic:"enchantment", force:"evocation"};
    for (const type of types) if (elemental[type]) return elemental[type];
    if (activity?.type === "heal") return "healing";
    return ({abj:"abjuration", con:"conjuration", div:"divination", enc:"enchantment", evo:"evocation", ill:"illusion", nec:"necromancy", trs:"transmutation"})[system.school] ?? "evocation";
  }
  if (!attack && item.type !== "weapon") return null;
  const base = normalize(system.type?.baseItem ?? system.baseItem);
  const weapons = [
    [/crossbow/, "crossbow"], [/longbow|shortbow|oathbow|\bbow\b/, "bow"],
    [/rapier|dagger|shortsword|scimitar/, "rapier"], [/axe|hatchet/, "axe"],
    [/quarterstaff|staff|club|mace|maul|hammer|flail/, "staff"],
    [/unarmed|fist|punch|kick|martial/, "unarmed"], [/bite|fang|beak/, "bite"],
    [/claw|talon|rend/, "claw"], [/sword|blade|glaive|halberd|scythe/, "slash"],
    [/spear|pike|javelin|trident|lance/, "rapier"]
  ];
  for (const candidate of [base, text]) {
    for (const [pattern, pool] of weapons) if (pattern.test(candidate)) return pool;
  }
  return "slash";
}

// Select every alternative once before refilling; also avoid repeats across refills.
export class ShuffleBags {
  constructor(random = Math.random) { this.random = random; this.bags = new Map(); }
  next(key, files) {
    const unique = [...new Set(files)];
    if (!unique.length) return null;
    const signature = JSON.stringify(unique);
    let state = this.bags.get(key);
    if (!state || state.signature !== signature) state = {signature, remaining: [], last: null};
    if (!state.remaining.length) {
      state.remaining = unique.slice();
      for (let i = state.remaining.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [state.remaining[i], state.remaining[j]] = [state.remaining[j], state.remaining[i]];
      }
      const end = state.remaining.length - 1;
      if (end > 0 && state.remaining[end] === state.last) [state.remaining[0], state.remaining[end]] = [state.remaining[end], state.remaining[0]];
    }
    state.last = state.remaining.pop();
    this.bags.set(key, state);
    return state.last;
  }
}

export function eventKind(message) {
  const flags = message.flags?.dnd5e ?? {};
  const usage = ["usage", "dnd5e.usage"].includes(message.type) || flags.messageType === "usage";
  if (usage) return "use";
  if (flags.roll?.type === "attack") return "attack";
  return ["skill", "ability", "abilityCheck", "check", "savingThrow", "save", "tool", "initiative"].includes(flags.roll?.type) ? "check" : null;
}

export function canHear(message, user) {
  const whisper = message.whisper ?? [];
  if (message.blind && !user.isGM) return false;
  if (whisper.length && !whisper.includes(user.id) && message.author?.id !== user.id) return false;
  return message.isContentVisible !== false;
}

export function safePath(path) {
  return typeof path === "string" && path.length < 1024 && !/[\\\x00-\x1f]/.test(path)
    && !/(^|\/)\.\.(\/|$)/.test(path) && !/^[a-z]+:/i.test(path)
    && !path.startsWith("/") && /\.(ogg|mp3|wav|webm|flac)$/i.test(path);
}
