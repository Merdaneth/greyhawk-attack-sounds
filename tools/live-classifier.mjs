// Run only with explicit permission for live OpenRouter calls. Never prints keys.
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createClassifier} from '../service/classifier.mjs';

const directory=new URL('../service/private-data/',import.meta.url);
await mkdir(directory,{recursive:true});
const catalog=JSON.parse(await readFile(new URL('../sounds/catalog.json',import.meta.url),'utf8'));
let calls=0;
const classifier=await createClassifier({apiKey:process.env.OPENROUTER_API_KEY,catalog,model:process.env.OPENROUTER_MODEL||'typesafe/jev-1.14',
  cacheFile:fileURLToPath(new URL('live-smoke-cache.json',directory)),fetchImpl:(...args)=>{calls++;return fetch(...args);}});
const cases=[
  {action:{name:'Winter Grasp',itemType:'feat',activityType:'save',description:'The creature releases a crackling wave of freezing ice and frost, striking nearby enemies with cold damage.'},expected:['cold']},
  {action:{name:'Storm Archive',itemType:'feat',activityType:'save',description:'An electrical discharge arcs from the caster fingertips into a target, dealing lightning damage.'},expected:['lightning']},
  {action:{name:'Merciful Touch',itemType:'feat',activityType:'heal',description:'Warm restorative magic closes wounds and restores an ally hit points.'},expected:['healing']},
  {action:{name:'The Quiet Branch',itemType:'weapon',activityType:'attack',baseWeapon:'longbow',description:'Draw and release an arrow from this wooden longbow.'},expected:['bow']},
  {action:{name:'Historical Recall',activityType:'skill',skill:'his',description:'Silently remember the year an ancient dynasty began. No spell, spoken words or physical action.'},expected:['silent']}
];
const results=[];
for(const example of cases){
  const result=await classifier.classify(example.action);
  results.push({action:example.action.name,pool:result.pool,confidence:result.confidence,model:result.model,expected:example.expected,matched:example.expected.includes(result.pool),cached:result.cached});
}
const beforeReplay=calls;
for(const example of cases){const result=await classifier.classify(example.action);if(!result.cached)throw new Error('Second pass failed to use the persistent cache.');}
if(calls!==beforeReplay)throw new Error('Cached replay made an unexpected paid request.');
const report={at:new Date().toISOString(),upstreamCalls:calls,replayCalls:calls-beforeReplay,results};
await writeFile(new URL('live-smoke-report.json',directory),JSON.stringify(report,null,2),{mode:0o600});
console.log(JSON.stringify(report,null,2));
if(results.some(result=>!result.matched))process.exitCode=2;
