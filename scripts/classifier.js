export const PROMPT_VERSION = 1;
const text = (value, limit=4000) => String(value ?? "").replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;/g," ").replace(/\s+/g," ").trim().slice(0,limit);

// Only action data: never actor names, targets, chat history, roll results or audio files.
export function describeAction(item, activity, message={}) {
  const roll = message.flags?.dnd5e?.roll ?? {};
  return {
    name:text(item?.name || message.flavor || roll.skillId || roll.abilityId || roll.type || "Unknown action",160),
    itemType:text(item?.type,40), identifier:text(item?.system?.identifier,160),
    description:text(item?.system?.description?.value),
    activity:text(activity?.name,160), activityType:text(activity?.type || roll.type,40),
    attackType:text(activity?.attack?.type?.value,40), attackMode:text(roll.attackMode,40),
    school:text(item?.system?.school,40), baseWeapon:text(item?.system?.type?.baseItem || item?.system?.baseItem,80),
    damageTypes:[...new Set((activity?.damage?.parts ?? []).flatMap(p=>Array.from(p.types ?? [])))].map(t=>text(t,40)).sort(),
    ability:text(roll.abilityId,40), skill:text(roll.skillId,40)
  };
}
export async function actionKey(descriptor) {
  const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(describeActionFromData(descriptor))));
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
}
export function describeActionFromData(data) {
  const result={};
  for (const [key,limit] of Object.entries({name:160,itemType:40,identifier:160,description:4000,activity:160,activityType:40,attackType:40,attackMode:40,school:40,baseWeapon:80})) result[key]=text(data?.[key],limit);
  result.damageTypes=Array.isArray(data?.damageTypes)?[...new Set(data.damageTypes.map(t=>text(t,40)))].slice(0,16).sort():[];
  result.ability=text(data?.ability,40);result.skill=text(data?.skill,40);
  return result;
}

export class ClassificationManager {
  constructor({readCache,writeCache,request,pools,onSeen=()=>{}}) {
    Object.assign(this,{readCache,writeCache,request,pools,onSeen});
    this.inflight=new Map();this.failures=new Map();this.writes=Promise.resolve();this.recent=new Map();
  }
  valid(pool) {return pool==="silent" || Object.hasOwn(this.pools(),pool);}
  async remember(descriptor) {
    const key=await actionKey(descriptor);
    this.recent.set(key,descriptor);if(this.recent.size>200)this.recent.delete(this.recent.keys().next().value);
    this.onSeen(this.recent);return key;
  }
  async store(key,record) {
    const write=this.writes.then(async()=>{
      const current=this.readCache();
      if(!Object.hasOwn(current,key)&&Object.keys(current).length>=5000)throw new Error("Classification cache is full. Remove unused assignments before adding more.");
      await this.writeCache({...current,[key]:record});return record;
    });
    this.writes=write.catch(()=>{});return write;
  }
  async choose(descriptor,{force=false}={}) {
    const key=await this.remember(descriptor);
    const cached=this.readCache()[key];
    if(!force&&cached&&this.valid(cached.pool))return cached;
    if(this.inflight.has(key))return this.inflight.get(key);
    if(!force&&(this.failures.get(key)??0)>Date.now())throw new Error("Classifier temporarily unavailable; retry in one minute.");
    const promise=(async()=>{
      try {
        const answer=await this.request(descriptor,{force});
        if(!this.valid(answer?.pool)||!Number.isFinite(answer.confidence)||answer.confidence<0||answer.confidence>1)throw new Error("Classifier returned an invalid sound choice.");
        const record={pool:answer.pool,confidence:answer.confidence,model:text(answer.model,120),source:"ai",at:Date.now(),promptVersion:PROMPT_VERSION};
        // A manual edit made while the AI request ran always wins.
        const latest=this.readCache()[key];
        if(latest?.source==="manual"&&latest!==cached)return latest;
        await this.store(key,record);this.failures.delete(key);return record;
      }catch(error){this.failures.set(key,Date.now()+60000);throw error;}
      finally{this.inflight.delete(key);}
    })();this.inflight.set(key,promise);return promise;
  }
  async customize(key,pool) {
    if(!/^[a-f0-9]{64}$/.test(key)||!this.valid(pool))throw new Error("Invalid action or sound pool.");
    return this.store(key,{pool,source:"manual",at:Date.now()});
  }
}

export async function requestClassification(endpoint,token,descriptor,{force=false,fetchImpl=fetch}={}) {
  if(!token)throw new Error("Configure the classifier service token in the Sound Library first.");
  const url=new URL(endpoint,location.href);
  if(url.origin!==location.origin&&url.protocol!=="https:")throw new Error("Use an HTTPS classifier endpoint, or a path on this Foundry server.");
  const response=await fetchImpl(url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},body:JSON.stringify({action:describeActionFromData(descriptor),force}),signal:AbortSignal.timeout(8000),redirect:"error",credentials:"omit"});
  if(!response.ok)throw new Error(`Classifier service returned HTTP ${response.status}.`);
  return response.json();
}
