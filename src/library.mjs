import {importsFor} from './imports.mjs';
import {addSample,costSignal} from './efficiency.mjs';
import {location} from './location.mjs';
import {presentation,sourceTerms,supportingTest,testStem,outcomeStats,allowance} from './evidence.mjs';
// Project-scoped evidence. Store a bounded description of activity, never raw tool
// arguments, prompts, file text or model responses. Optional local embeddings
// are sensitive derived data. No commands execute here.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {digest,shellCommand} from './events.mjs';
import {valid,signature} from './procedures.mjs';
import {init,available} from './engine.mjs';
import {choose,fuse} from './fusion.mjs';
import {symbolOf,weakOverlap,focus,conceptsFor,docSummary,shortName} from './query.mjs';

const day=86400000, age=30*day;
const hex=/^[a-f0-9]{64}$/,idPattern=/^[a-f0-9]{16}$/;
const isName=s=>typeof s==='string'&&s.length<=180&&
  /^(?:[A-Za-z0-9_][\w.-]*\/){0,10}[\w-][\w.-]*\.(?:[cm]?[jt]sx?|py|rs|go|java|rb|php|css|html|sql|vue|svelte|md|toml)$/i.test(s)&&
  !s.includes('..')&&!/(?:^|\/)(?:node_modules|dist|vendor|credentials?|secrets?)(?:[./_-]|$)/i.test(s);
const labelOK=s=>typeof s==='string'&&/^[\w -]{1,64}$/.test(s);
function load(f,otherwise,limit=256000){
  try{
    const st=fs.lstatSync(f);
    if(!st.isFile()||st.size>limit)throw Error('Invalid RepoStride record');
    return JSON.parse(fs.readFileSync(f,'utf8'));
  }catch(e){if(e.code==='ENOENT')return otherwise;throw e}
}
function save(f,obj){
  const tmp=f+'.'+randomUUID();
  fs.writeFileSync(tmp,JSON.stringify(obj),{flag:'wx',mode:0o600});
  fs.renameSync(tmp,f);
}
function locked(db,key,fn){
  const lock=path.join(db,key+'.busy');
  try{fs.writeFileSync(lock,'',{flag:'wx',mode:0o600})}
  catch(e){if(e.code==='EEXIST')throw Error('Concurrent update. Retry after this operation.');throw e}
  try{return fn()}finally{fs.unlinkSync(lock)}
}
function inspect(root,name){
  if(!isName(name))return;
  try{
    const f=path.join(root,name),stat=fs.lstatSync(f);
    if(stat.isFile()&&stat.size<=4194304&&fs.realpathSync(f).startsWith(fs.realpathSync(root)+path.sep))return digest(fs.readFileSync(f));
  }catch{}
}
function relative(root,f){
  if(typeof f!=='string'||!f||f.includes('..'))return;
  const name=path.relative(root,path.resolve(root,f)).split(path.sep).join('/');
  if(inspect(root,name))return name;
}
function sourceBytes(root,name){
  if(!isName(name))return;
  try{
    const f=path.join(root,name),st=fs.lstatSync(f);
    if(st.isFile()&&st.nlink===1&&st.size<=262144&&fs.realpathSync(f)===path.join(fs.realpathSync(root),name))
      return fs.readFileSync(f);
  }catch{}
}
function layout(root,name){
  const data=sourceBytes(root,name);
  return data&&presentation(name,data);
}
// A cumulative trace can contain both sides of an import in its write set.
// Recheck just the named targets of an already supported combination.
export function importsBetween(root,files){
  const out=[];
  for(const file of files){
    const data=sourceBytes(root,file);
    if(!data)continue;
    for(const input of importsFor(file,data.toString('utf8'),files))out.push({file,input});
  }
  return out;
}
// Follow bounded static dependencies, including one intermediate module.
export function dependencies(root,steps){
  const seen=new Set(steps.map(s=>s.file));
  const queue=[...seen].map(f=>[f,0]),hashes={};
  let probes=0;
  for(const [file,depth] of queue){
    if(!/\.(?:[cm]?[jt]sx?|py)$/.test(file))continue;
    const target=path.join(root,file);
    if(fs.statSync(target).size>262144)continue;
    const matches=importsFor(file,fs.readFileSync(target,'utf8'),{has(name){
      if(seen.has(name))return true;
      if(++probes>512||seen.size>=steps.length+32)return false;
      const hash=inspect(root,name);
      if(!hash)return false;
      hashes[name]=hash;
      seen.add(name);
      return true;
    }});
    if(depth===0)for(const name of matches)if(Object.hasOwn(hashes,name)&&!queue.some(([f])=>f===name))queue.push([name,1]);
  }
  return hashes;
}
function docKeys(root,steps){
  const targets=steps.filter(x=>x.action==='write');
  if(targets.length!==1)return [];
  const f=path.join(root,targets[0].file);
  if(fs.statSync(f).size>262144)return [];
  return conceptsFor(docSummary(fs.readFileSync(f,'utf8'))).map(w=>digest('doc/'+w));
}
function artifact(root,row){
  const input=row.tool_input||{};
  const name=row.tool_name;
  let files=[],action;
  if(['Read','Edit','Write','MultiEdit'].includes(name)){
    action=name==='Read'?'read':'write';files=[input.file_path];
  }else if(name==='apply_patch'){
    action='write';
    files=[...String(input.command??input.patch??'').matchAll(/^\*\*\* (?:Add|Update) File: ([^\r\n]+)$/gm)].map(m=>m[1]);
  }else if(['Bash','PowerShell'].includes(name)){
    const m=/^(?:cat|Get-Content(?: -LiteralPath)?|type) (?:'([^']+)'|"([^"]+)"|([\w.\/\\-]+))$/i.exec(shellCommand(input.command));
    if(m){action='read';files=[m[1]||m[2]||m[3]]}
  }
  return files.slice(0,12).map(f=>relative(root,f)).filter(Boolean).map(file=>({action,file}));
}
function validate(s){
  return s&&idPattern.test(s.id)&&Array.isArray(s.steps)&&s.steps.length<=32&&
    s.steps.every(x=>x&&['read','write'].includes(x.action)&&isName(x.file))&&
    valid(s.command)&&hex.test(s.stamp)&&Array.isArray(s.sessions)&&s.sessions.every(x=>hex.test(x))&&
    s.steps.every(x=>hex.test(s.fingerprints?.[x.file]))&&
    (!s.label||labelOK(s.label))&&Number.isSafeInteger(s.time)&&s.time<=Date.now()+1000;
}
const recordFiles=db=>fs.readdirSync(db).filter(f=>/^[a-f0-9]{16}\.skill$/.test(f));
function entries(db){
  return recordFiles(db).map(f=>load(path.join(db,f),null)).filter(validate);
}
export function config(root,mode){
  const file=path.join(init(root),'mode');
  if(mode!==undefined){
    if(!['on','off'].includes(mode))throw Error('Choose on or off');
    save(file,{optimize:mode==='on'});
  }
  return load(file,{}).optimize===true;
}
export function budget(root,value){
  const file=path.join(init(root),'hint-budget.json');
  const validLimit=n=>Number.isInteger(n)&&n>=0&&n<=65;
  if(value!==undefined){
    if(!validLimit(value))throw Error('Choose a whole number from 0 through 65');
    save(file,{limit:value});
  }
  const limit=load(file,{}).limit;
  return validLimit(limit)?limit:65;
}
export function health(root,client,row){
  const db=init(root);
  if(!row){
    return Object.fromEntries(['codex','claude','manual'].map(c=>[c,load(path.join(db,c+'.activity'),{})]));
  }
  if(!['codex','claude','manual'].includes(client))return;
  const f=path.join(db,client+'.activity');
  if(!['SessionStart','UserPromptSubmit','PreCompact','PostToolUse','PostToolUseFailure','HintReturned','OutputReturned'].includes(row.hook_event_name))return;
  const state=load(f,{});
  state[row.hook_event_name]=new Date().toISOString();
  save(f,state);
}
export function request(root,row,start=false){
  const db=init(root),s=digest(String(row.session_id)),file=path.join(db,s+'.turn');
  if(start)save(file,{nonce:randomUUID(),time:Date.now(),terms:features(row.prompt||'')});
  if(row.turn_id)return digest(s+'/'+row.turn_id);
  const current=load(file,null);
  if(current&&Date.now()-current.time<3600000)return digest(s+'/'+current.nonce);
}
// Never put arbitrary shell arguments or tool output in a reminder.
const safeDeadEnd=c=>typeof c==='string'&&/^(?:(?:npm|pnpm|yarn|bun) run (?:lint|build|check|typecheck)|(?:tsc|npx tsc) --noEmit|make (?:build|lint|check)|git (?:status|diff)|(?:ruff|cargo) check)$/.test(c);
export function capture(root,row,procedure,success,defer){
  if(!row.session_id)return;
  const db=init(root),req=request(root,row);
  const session=digest(String(row.session_id)),now=Date.now();
  if(procedure?.pass===false)locked(db,'skills',()=>{
    for(const s of entries(db))if(s.command===procedure.command){
      const recovered=evidence(s).filter(o=>o.failure?.command===s.command&&o.failure.stamp===procedure.stamp)
        .map(o=>o.session);
      const earlier=s.stamp===procedure.stamp&&now-s.time<age&&Array.isArray(s.recovered)?s.recovered:[];
      save(path.join(db,s.id+'.skill'),{...s,sessions:[],observations:[],
        recovered:[...new Set([...earlier,...recovered])].slice(-16),failed:now,time:now});
    }
  });
  if(!req)return;
  const additions=success?artifact(root,row):[];
  const cmd=procedure?.command||shellCommand(row.tool_input?.command);
  const track=safeDeadEnd(cmd);
  if(!additions.length&&!procedure&&!success&&!track){
    const f=path.join(db,req+'.trace');
    if(fs.existsSync(f))save(f,{time:now,steps:[]});
    return;
  }
  if(!additions.length&&!procedure&&!track)return;
  locked(db,req,()=>{
    const f=path.join(db,req+'.trace'),trace=load(f,{time:now,steps:[]});
    if(!Array.isArray(trace.steps)||now-trace.time>=600000){
      trace.steps=[];delete trace.failure;delete trace.overflow;delete trace.sequence;delete trace.avoid;
    }
    const avoid=(trace.avoid||[]).filter(c=>safeDeadEnd(c)&&c!==cmd).slice(track&&!success?-2:-3);
    if(track&&!success)avoid.push(cmd);
    if(track&&!procedure){
      save(f,success?{...trace,time:now,avoid}:{time:now,steps:[],avoid});
      return;
    }
    if(procedure?.pass===false){
      save(f,{time:now,steps:[],avoid,failure:{command:procedure.command,stamp:procedure.stamp}});
      return;
    }
    for(const step of additions){
      if(!trace.steps.some(x=>x.action===step.action&&x.file===step.file))trace.steps.push(step);
    }
    if(trace.steps.length>32){save(f,{time:now,steps:[],overflow:true});return}
    if(trace.overflow)return;
    save(f,{time:now,steps:trace.steps,avoid,failure:trace.failure,sequence:trace.sequence});
    if(!procedure?.pass||!trace.steps.length||!valid(procedure.command))return;
    // Build-only workflows can be inspected but never count as tests.
    if(!trailingTest(procedure.command)&&!trace.steps.some(x=>x.action==='write'))return;
    const fingerprints={};
    for(const step of trace.steps){
      const value=inspect(root,step.file);if(!value)return;
      fingerprints[step.file]=value;
    }
    const {command,stamp}=procedure,steps=trace.steps;
    if(defer&&!steps.some(step=>step.action==='write'))return;
    const id=digest(JSON.stringify([steps,command])).slice(0,16);
    // A link is usable only when both observations survive commit, and only
    // for adjacent distinct checks in the same uninterrupted request.
    const last=trace.sequence;
    const sequence=last?.id===id?last:{id,previous:last?.id,run:last?.run||randomUUID()};
    save(f,{time:now,steps,avoid:[],failure:trace.failure,sequence});
    const imports=dependencies(root,steps);
    const commit=()=>locked(db,'skills',()=>{
      if(defer&&(signature(root,command)!==stamp||
          Object.entries({...fingerprints,...imports}).some(([f,hash])=>inspect(root,f)!==hash)||
          JSON.stringify(imports)!==JSON.stringify(dependencies(root,steps))))return;
      const file=path.join(db,id+'.skill'),old=load(file,null);
      if(defer&&old?.failed>=now)return;
      const prior=validate(old)&&old.stamp===stamp&&now-old.time<age?old:null;
      const sessions=[...new Set([...(prior?.sessions||[]),session])].slice(-16);
      const turn=load(path.join(db,session+'.turn'),{});
      const terms=row.prompt?features(row.prompt):now-turn.time<3600000?turn.terms:[];
      const observations=evidence(prior||{sessions:[]}).filter(o=>sessions.includes(o.session)&&o.session!==session);
      observations.push({session,avoid,terms:Array.isArray(terms)?terms.slice(0,16):[],failure:trace.failure,
        previous:sequence.previous,run:sequence.run});
      const layouts=Object.fromEntries(steps.map(({file})=>[file,layout(root,file)]));
      save(file,{id,steps,command,stamp,fingerprints,layouts,sessions,observations,recovered:prior?.recovered,
        responses:outcomeStats(prior).history,blocked:prior?.blocked,lastFailure:prior?.lastFailure,
        samples:prior?.samples,
        profile:prior&&steps.every(x=>prior.fingerprints[x.file]===fingerprints[x.file])?prior.profile:undefined,
        dependencies:imports,docKeys:docKeys(root,steps),docSchema:3,
        time:now,label:old?.label||'',disabled:old?.disabled===true,
        phrases:phrases(old),misses:misses(old),embeddings:embeddings(old)});
    });
    if(defer)defer(id,commit);
    else commit();
  });
}
export function library(root,exists=()=>true,filter=()=>true){
  const db=init(root),now=Date.now(),memo=new Map();
  const hash=f=>{if(!memo.has(f))memo.set(f,inspect(root,f));return memo.get(f)};
  return entries(db).filter(filter).map(s=>{
    const reads=[],writes=[];
    for(const x of s.steps)(x.action==='read'?reads:writes).push(x.file);
    const support=s.sessions.length,days=Math.max(0,Math.floor((now-s.time)/day));
    const imports=Object.entries(s.dependencies||{});
    const current=imports.every(([name,value])=>hex.test(value)&&hash(name)===value)&&
      s.steps.every(x=>hash(x.file)===s.fingerprints[x.file]||
        (hash(x.file)&&hex.test(s.layouts?.[x.file])&&layout(root,x.file)===s.layouts[x.file]))&&
      signature(root,s.command)===s.stamp&&exists(s.command.split(' ')[0]);
    const state=s.disabled?'muted':now-s.time>age?'expired':!support?'failed':!current?'changed':support<2?'learning':'ready';
    const confidence=state==='ready'?Math.min(99,80+Math.min(4,support-2)*4-Math.floor(days/3)-15*misses(s)):0;
    const recovery=confirmedRecovery(root,s,exists);
    return {id:s.id,label:s.label||'',state,support,confidence,reads,writes,command:s.command,steps:s.steps,time:s.time,recovery,
      avoid:[...new Set(evidence(s).at(-1)?.avoid||[])].filter(c=>safeDeadEnd(c)&&
        new Set(evidence(s).filter(o=>o.avoid?.includes(c)).map(o=>o.session)).size>=2).slice(0,3),
      outcomes:outcomeStats(s),
      taught:phrases(s).length,misses:misses(s),dependencies:imports.map(([name])=>name)};
  }).sort((a,b)=>b.time-a.time||a.id.localeCompare(b.id));
}
// Build a private, in-memory view for composition. Public plans contain
// workflow IDs and evidence counts, never per-session identifiers or terms.
export function compositionRows(root,exists,task=''){
  const meta=new Map(),key=topicKey(task);
  const rows=library(root,exists,s=>{
    if(s.disabled||s.sessions.length<2)return false;
    const observations=evidence(s);
    const repeated=new Map();
    for(const o of observations)for(const w of new Set(Array.isArray(o.terms)?o.terms:[]))
      repeated.set(w,(repeated.get(w)||0)+1);
    meta.set(s.id,{
      denied:(!!key&&Array.isArray(s.blocked)&&s.blocked.includes(key))||costSignal(s.samples,task)==='higher',
      topics:new Set([...repeated].filter(([,count])=>count>=2).map(([w])=>w)),
      docs:new Set(s.docSchema===3&&Array.isArray(s.docKeys)?s.docKeys:[]),
      observations:observations.filter(o=>typeof o.run==='string'&&o.run.length===36)
        .map(({run,session,previous})=>({run,session,previous}))
    });
    return true;
  });
  return rows.filter(r=>r.state==='ready').map(r=>({...r,...meta.get(r.id)}));
}
// Rebuild links from surviving observations. A single prolific session gets
// one vote, and a removed, stale or interrupted step cannot bridge a gap.
const pair=(a,b)=>a+'>'+b;
export function sequences(rows){
  const byId=new Map(rows.map(s=>[s.id,s]));
  const counts=new Map();
  for(const b of rows)for(const o of b.observations){
    const a=byId.get(o.previous);
    if(!a||a===b||a.command===b.command||!a.observations.some(x=>x.session===o.session&&x.run===o.run))continue;
    const id=pair(a.id,b.id);
    if(!counts.has(id))counts.set(id,{from:a.id,to:b.id,sessions:new Set()});
    counts.get(id).sessions.add(o.session);
  }
  return [...counts.values()].filter(e=>e.sessions.size>=2&&!counts.has(pair(e.to,e.from)))
    .map(e=>({from:e.from,to:e.to,support:e.sessions.size,kind:'observed'}));
}
function embeddings(s){
  return Array.isArray(s?.embeddings)?s.embeddings.filter(v=>Array.isArray(v)&&v.length===384&&
    v.every(n=>Number.isFinite(n)&&Math.abs(n)<=1)).slice(0,12):[];
}
export function samples(root){
  return new Map(entries(init(root)).map(s=>[s.id,embeddings(s)]));
}
export function autoMode(root){
  return load(path.join(init(root),'semantic.json'),{}).automatic===true;
}
export function learnedSamples(root){
  const vectors=new Map();
  if(!autoMode(root))return vectors;
  for(const s of entries(init(root))){
    const values=evidence(s).flatMap(o=>embeddings({embeddings:[o.embedding]}));
    if(values.length>=2)vectors.set(s.id,values);
  }
  return vectors;
}
// One snapshot of the vectors. Suppress repeated module prefixes in the
// embedding query only when they occur in every eligible procedure.
export function semanticRecords(root,text){
  const automatic=autoMode(root);
  const items=entries(init(root)).filter(s=>!s.disabled&&s.sessions.length>=2);
  let shared;
  const records=[];
  for(const s of items){
    const terms=new Set(tokens(s.steps.filter(x=>x.action==='write').map(x=>x.file).join(' ')));
    shared=shared?new Set([...shared].filter(t=>terms.has(t))):terms;
    const taught=embeddings(s);
    const learned=automatic?evidence(s).flatMap(o=>embeddings({embeddings:[o.embedding]})):[];
    const profile=embeddings({embeddings:[s.profile]})[0];
    if(taught.length||learned.length>=2||profile)records.push({id:s.id,taught,learned,profile});
  }
  const focused=items.length>=3&&shared?.size?
    text.replace(/\b[a-z0-9]+\b/gi,t=>shared.has(t.toLowerCase())?'':t).replace(/\s+/g,' ').trim():text;
  return {records,query:features(focused).length>=2?focused:text};
}
// Attach a prompt vector only when one procedure accounts for this session.
// Failed checks clear observations. Each session contributes at most one vote.
export function annotate(root,sessionId,embedding){
  const db=init(root),session=digest(String(sessionId));
  if(!autoMode(root)||!embeddings({embeddings:[embedding]}).length)return false;
  return locked(db,'skills',()=>{
    const matches=entries(db).filter(s=>evidence(s).some(o=>o.session===session));
    if(matches.length!==1||matches[0].disabled)return false;
    const s=matches[0];
    s.observations=evidence(s).map(o=>o.session===session?{...o,embedding}:o);
    save(path.join(db,s.id+'.skill'),s);
    return true;
  });
}
// Store a single derived vector per verified route, never the documentation text.
export async function indexProfiles(root,embed,onlySession){
  if(!semanticMode(root))throw Error('Enable local AI before indexing');
  const session=onlySession&&digest(String(onlySession)),db=init(root);
  const items=library(root,()=>true,s=>!session||s.sessions.includes(session));
  let indexed=0;
  for(const s of items){
    if(s.state!=='ready'||s.writes.length!==1)continue;
    const name=s.writes[0],bytes=sourceBytes(root,name);
    if(!bytes)continue;
    const description=docSummary(bytes.toString('utf8'));
    const text=[path.parse(name).name,testStem(s.command),description].join(' ')
      .replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[-_]+/g,' ').trim().slice(0,120);
    if(conceptsFor(text).length<2)continue;
    const vector=await embed(text);
    if(!embeddings({embeddings:[vector]}).length)throw Error('Invalid profile');
    locked(db,'skills',()=>{
      const f=path.join(db,s.id+'.skill'),current=load(f,null);
      if(!validate(current)||current.disabled||current.time!==s.time||digest(bytes)!==current.fingerprints[name])return;
      save(f,{...current,profile:vector});indexed++;
    });
  }
  return {indexed};
}
function topicKey(text){
  const task=focus(text),terms=conceptsFor(task).sort();
  if(terms.length<2){
    const names=task.split(/[.!?\n]/)[0].replace(/^(?:please\s+)?\w+\s+/i,'').split(/\s+(?:and|then|plus|with|&)\s+|,\s*/i);
    if(names.length>1)terms.push(...names.map(shortName).filter(Boolean).sort());
  }
  return terms.length>=2?digest('blocked/'+terms.join(' ')):undefined;
}
// Accept only the exact workflow confirmed in this finished write turn.
// A paired hint cannot assign its whole turn cost to either constituent.
export function learnCost(root,session,prompt,id,usage){
  if(!session||!validUsage(usage)||!usage.commands)return;
  const db=init(root),stamp=digest(session);
  locked(db,'skills',()=>{
    const current=entries(db).filter(s=>!s.disabled&&s.sessions.includes(stamp)&&s.steps.some(x=>x.action==='write'));
    if(current.length!==1||id&&id!==current[0].id)return;
    const [s]=current;
    s.samples=addSample(s.samples,session,prompt,!!id,usage);
    save(path.join(db,s.id+'.skill'),s);
  });
}
export function recordOutcome(root,id,text,outcome){
  if(!idPattern.test(id)||!['passed','used','unused','failed','miss'].includes(outcome))throw Error('Invalid feedback');
  const db=init(root);
  locked(db,'skills',()=>{
    const f=path.join(db,id+'.skill'),s=load(f,null);
    if(!validate(s)||s.id!==id)throw Error('Unknown memory ID');
    const key=topicKey(text);
    if(outcome==='miss'&&!key)throw Error('Give at least two topic words');
    const history=outcomeStats(s).history;
    const negative=Array.isArray(s.blocked)?s.blocked.filter(x=>hex.test(x)&&x!==key):[];
    if(outcome!=='miss')s.responses=[...history,outcome].slice(-8);
    if(outcome==='miss'||outcome==='failed'&&history.at(-1)==='failed'&&key===s.lastFailure){
      if(key)s.blocked=[...negative,key].slice(-12);
    }else if(outcome==='passed')s.blocked=negative;
    s.lastFailure=outcome==='failed'?key:undefined;
    save(f,s);
  });
}
export function semanticMode(root,mode){
  const file=path.join(init(root),'semantic.json');
  if(mode!==undefined){
    if(!['on','off','auto'].includes(mode))throw Error('Choose on, auto or off');
    save(file,{enabled:mode!=='off',automatic:mode==='auto'});
  }
  return load(file,{}).enabled===true;
}
export function edit(root,id,operation,text,embedding){
  if(!idPattern.test(id))throw Error('Invalid memory ID');
  const db=init(root);
  return locked(db,'skills',()=>{
    const f=path.join(db,id+'.skill'),s=load(f,null);
    if(!validate(s)||s.id!==id)throw Error('Unknown memory ID');
    if(operation==='delete'){fs.unlinkSync(f);return}
    if(operation==='label'&&labelOK(text))s.label=text.trim();
    else if(operation==='teach'){
      const keys=features(text);
      if(keys.length<2||keys.length>8)throw Error('Use a distinctive phrase with 2–8 topic words');
      const list=phrases(s);
      if(!list.some(p=>p.length===keys.length&&p.every(k=>keys.includes(k)))){
        if(list.length>=12)throw Error('Phrase limit reached. Clear phrases before teaching more.');
        list.push(keys);
      }
      s.phrases=list;
      if(embedding){
        const vectors=embeddings(s);
        if(!vectors.some(v=>v.every((n,i)=>n===embedding[i])))vectors.push(embedding);
        s.embeddings=vectors.slice(-12);
      }
    }else if(operation==='unlearn'){
      s.phrases=[];s.embeddings=[];delete s.profile;
      s.observations=evidence(s).map(({embedding,...o})=>o);
    }
    else if(operation==='miss'){
      s.misses=Math.min(2,misses(s)+1);
      if(s.misses===2)s.disabled=true;
    }else if(operation==='helpful'){s.misses=0;s.blocked=[];s.responses=[];delete s.lastFailure;delete s.samples}
    else if(['mute','enable'].includes(operation)){
      s.disabled=operation==='mute';
      if(!s.disabled)s.misses=0;
    }else throw Error('Choose mute, enable, delete, teach, unlearn, miss, helpful or label with 1–64 simple characters');
    save(f,s);
  });
}
function misses(s){return [1,2].includes(s?.misses)?s.misses:0}
function phrases(s){
  if(!Array.isArray(s?.phrases))return [];
  return s.phrases.filter(p=>Array.isArray(p)&&p.length>=2&&p.length<=8&&
    new Set(p).size===p.length&&p.every(k=>typeof k==='string'&&hex.test(k))).slice(0,12);
}
const inputs=s=>new Set([...s.reads,...(s.dependencies||[])]);
function graphIndex(items){
  const ready=items.filter(s=>s.state==='ready'),links=[];
  const producers=new Map(),readers=new Map(),conflicts=new Map();
  for(const s of ready)for(const f of inputs(s))readers.set(f,(readers.get(f)||0)+1);
  for(const s of ready)for(const f of new Set(s.writes)){
    if(!producers.has(f))producers.set(f,[]);
    producers.get(f).push(s);
  }
  for(const s of ready)for(const f of inputs(s)){
    // Common helpers should not drag their entire workflow into every plan.
    if(readers.get(f)>=4&&readers.get(f)>ready.length*.25)continue;
    const p=(producers.get(f)||[]).filter(v=>v.id!==s.id);
    if(p.length===1)links.push({from:p[0].id,to:s.id,file:f});
    if(p.length>1)conflicts.set(s.id,f);
  }
  return {links,conflicts};
}
export function graph(items){return graphIndex(items).links}
// Traverse consumers only for explicit inspection. No extra commands are
// authorized by a downstream relationship. Keep the shortest path per check.
export function downstream(items,id){
  const {links,conflicts}=graphIndex(items);
  const ready=new Map(items.filter(s=>s.state==='ready').map(s=>[s.id,s]));
  if(!ready.has(id))throw Error('Choose a ready procedure');
  const queue=[{id,via:[]}],visited=new Set([id]),seen=new Set([ready.get(id).command]),checks=[];
  for(const step of queue){
    if(step.via.length>=3)continue;
    for(const link of links){
      if(link.from!==step.id||visited.has(link.to)||conflicts.has(link.to))continue;
      const next=ready.get(link.to);
      if(next.misses||next.outcomes?.quiet)continue;
      const via=[...step.via,link.file];
      visited.add(next.id);
      queue.push({id:next.id,via});
      if(!seen.has(next.command)){
        checks.push({id:next.id,check:next.command,via});
        seen.add(next.command);
      }
      if(checks.length===12||visited.size>=64)return checks;
    }
  }
  return checks;
}
export function chain(items,id){
  const {links,conflicts}=graphIndex(items),ordered=[],visiting=new Set(),done=new Set();
  function visit(k){
    if(done.has(k))return;
    if(visiting.has(k))throw Error('Cyclic dependencies. Review procedures separately.');
    const s=items.find(v=>v.id===k&&v.state==='ready');
    if(!s)throw Error('Choose a ready procedure');
    if(visiting.size>=12||done.size>=24)throw Error('Plan too long for automatic composition');
    visiting.add(k);
    if(conflicts.has(k))throw Error('Multiple writers for '+conflicts.get(k)+'. Review separately.');
    for(const edge of links.filter(l=>l.to===k))visit(edge.from);
    visiting.delete(k);done.add(k);ordered.push(s);
  }
  visit(id);
  return {status:'review only',ordered};
}
const aliases=new Map();
for(const line of [
 'payment payments checkout billing charge charges transaction transactions',
 'login authentication signin auth credentials signon authenticate','basket cart trolley','ship shipping delivery dispatch postage freight',
 'logout signout logoff','password passcode passwords','registration signup register onboarding',
 'search lookup searching','cache caching cached','timeout timeouts deadline','email emails mail',
 'invoice invoices receipt receipts','refund refunds reimbursement reimburse','alert notification notifications alerts',
 'profile account accounts','catalog products product catalogue','price pricing prices cost costs',
 'order orders purchase purchases','export download exports','import upload imports',
 'pagination paging paginator','retry retries backoff','localization locale translation translations i18n',
 'settings configuration config preferences','subscription subscriptions membership','sync synchronize synchronization'
])for(const word of line.split(' '))aliases.set(word,line.split(' ')[0]);
const ignored=new Set('run the all our your and for change changes fix broken fails failed bug issue error test tests spec suite verify check validate testing npm build lint node src app read write file files code index js jsx mjs cjs ts tsx py lib main update add make please how does with again when this from into then'.split(' '));
const tokens=s=>[...new Set((s.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase()
  .replace(/\b(?:forgot(?:ten)?|reset)[ -]+(?:my |your )?password\b/g,'password reset')
  .replace(/\b(?:two[ -]factor|multi[ -]factor) authentication\b/g,'mfa authentication')
  .replace(/\b(?:time[ -]out|timed out|times out|timing out)\b/g,'timeout')
  .replace(/\b(?:money back|reverse (?:a |the )?charge)\b/g,'refund')
  .replace(/\b(?:sign|log)[ -]+(?:in|on)\b/g,'login').replace(/\b(?:log|sign)[ -]+out\b/g,'logout')
  .replace(/\bsign[ -]+up\b/g,'signup').replace(/\bcheck[ -]+out\b/g,'checkout')
  .replace(/\bv(?=\d+\.\d+)/g,'').match(/\b\d+(?:\.\d+)+\b|\b\d{2,}\b|[a-z0-9]{3,}/g)||[]).filter(t=>!ignored.has(t)))];
const numeric=t=>/^(?:\d{2,}|\d+(?:\.\d+)+)$/.test(t);
const generic=new Set('implement debug resolve repair investigate troubleshoot diagnose users user task relevant matching filename standalone shell call implementation reply briefly using use apply patch only should must need would could failing problem after before please support change handle return'.split(' '));
export function features(prompt){
  return [...new Set(tokens(prompt.slice(0,2000)).filter(t=>(numeric(t)||/^[a-z]{3,32}$/.test(t))&&!generic.has(t))
    .map(t=>digest('topic/'+(aliases.get(t)||t))))].slice(0,16);
}
function evidence(s){
  const rows=new Map();
  for(const o of Array.isArray(s.observations)?s.observations:[]){
    if(o&&s.sessions.includes(o.session))rows.set(o.session,o);
  }
  return [...rows.values()];
}
function confirmedRecovery(root,s,exists){
  const counts=new Map();
  const earlier=new Set(Array.isArray(s.recovered)?s.recovered.filter(h=>hex.test(h)):[]);
  if(earlier.size)counts.set(JSON.stringify([s.command,s.stamp]),earlier.size);
  for(const {failure,session} of evidence(s)){
    if(!failure||!valid(failure.command)||!hex.test(failure.stamp))continue;
    if(failure.command===s.command&&earlier.has(session))continue;
    const key=JSON.stringify([failure.command,failure.stamp]);
    counts.set(key,(counts.get(key)||0)+1);
  }
  const repeated=[...counts].filter(([,count])=>count>=2);
  if(repeated.length!==1)return;
  const [[key,support]]=repeated;
  const [command,stamp]=JSON.parse(key);
  if(signature(root,command)===stamp&&exists(command.split(' ')[0]))return {command,support};
}

// A trie preserves observed branches. Never splice two unrelated paths.
export function paths(items,prefix=[]){
  const nodes=[{id:0,kind:'start',value:'Project',routes:[]}],edges=[];
  const index=new Map();
  for(const item of items.filter(s=>s.state==='ready')){
    const steps=item.steps.map(s=>[s.action,s.file]);
    if(item.recovery)steps.unshift(['failed',item.recovery.command]);
    steps.push(['passed',item.command]);
    let from=0;
    for(const [kind,value] of steps){
      const key=JSON.stringify([from,kind,value]);
      if(!index.has(key)){
        const id=nodes.length;
        nodes.push({id,kind,value,routes:[]});
        edges.push({from,to:id});
        index.set(key,id);
      }
      from=index.get(key);
      nodes[from].routes.push(item.id);
    }
  }
  let cursor=0;
  for(const step of prefix){
    cursor=index.get(JSON.stringify([cursor,step.kind,step.value]));
    if(cursor===undefined)return {nodes,edges,next:[]};
  }
  const next=edges.filter(edge=>edge.from===cursor).map(edge=>nodes[edge.to]);
  return {nodes,edges,next};
}
function vector(words,table){
  const found=words.map(w=>table[w]).filter(v=>Array.isArray(v)&&v.length>=2&&v.length<=1024&&v.every(Number.isFinite));
  if(!found.length||found.some(v=>v.length!==found[0].length))return [];
  const sum=found[0].map((_,i)=>found.reduce((n,v)=>n+v[i],0));
  const length=Math.hypot(...sum);
  return length?sum.map(x=>x/length):[];
}
export function lookup(root,prompt,exists,semantic=[]){
  return rankEvidence(root,prompt,exists,semantic).rows;
}
function rankEvidence(root,prompt,exists,semantic){
  const blockedKey=topicKey(prompt);
  const context=new Map();
  const request=focus(prompt);
  const requestWords=conceptsFor(request);
  const surfaces=requestWords.filter(w=>/^(?:sidebar|navbar|footer|toolbar|tooltip|button|icon|stylesheet|dropdown|modal|dialog|panel|viewport|css)$/.test(w));
  const semanticVersion=prompt.match(/\b(first|second|third) (?:number|component|part) of (?:a |the )?semantic version\b/i);
  const versionField=semanticVersion&&({first:'major',second:'minor',third:'patch'})[semanticVersion[1].toLowerCase()];
  const topics=features(prompt);
  const q=[...new Set([...tokens(focus(prompt)),...tokens(prompt)])].slice(0,24);
  const symbol=symbolOf(prompt);
  const namedIds=new Set();
  const docQuery=conceptsFor(focus(prompt)).map(w=>digest('doc/'+w));
  const qualifiers=['partial','excludingfirst','excludinglast'].map(w=>digest('doc/'+w));
  const versionControl=/\b(?:branch(?:es)?|git|commit|rebase|worktree|cherry.pick|repository|merge)\b/i.test(prompt);
  // A duration example is still searchable, but is not an ID constraint.
  const codes=tokens(prompt.replace(/\b\d+(?=\s+(?:(?:milli|micro|nano)?seconds?|minutes?|hours?|days?|weeks?|years?)\b)/gi,'')).filter(numeric);
  const normalized=prompt.replaceAll('\\','/').replace(/(^|\s)\.\//g,'$1');
  const literals=new Set((normalized.match(/[\w./-]+/g)||[]).map(s=>s.replace(/[.]+$/,'')));
  const commandText=' '+normalized.replace(/[\x60"',;()]/g,' ').replace(/\.(?=\s|$)/g,'')+' ';
  const neural=new Map(semantic.map(s=>[s.id,s]));
  const frequency=new Map();
  let documents=0;
  const data=load(path.join(init(root),'vectors.json'),{},16000000);
  const v=vector(q,data);
  const results=[],scores=new Map();
  const matched=library(root,exists,s=>{
    const identifier=Boolean(symbol&&s.steps.some(x=>x.action==='write'&&path.parse(x.file).name===symbol));
    if(identifier)namedIds.add(s.id);
    if(s.disabled||s.sessions.length<2)return false;
    if(s.docSchema!==3){
      // Legacy vocabulary. Recompute in memory only, and never migrate a changed source.
      const written=s.steps.filter(x=>x.action==='write');
      const data=written.length===1&&sourceBytes(root,written[0].file);
      if(data&&digest(data)===s.fingerprints[written[0].file])
        s.docKeys=conceptsFor(docSummary(data.toString('utf8'))).map(w=>digest('doc/'+w));
    }
    documents++;
    const words=tokens([s.label,...s.steps.map(x=>x.file),s.command].join(' '));
    const stem=testStem(s.command);
    const plural=stem&&/^[a-z]{4,}$/.test(stem)&&!stem.endsWith('s')&&
      s.steps.some(x=>x.action==='write'&&path.parse(x.file).name===stem)&&
      q.includes(stem+'s')&&words.includes(stem);
    const literal=q.filter(t=>words.includes(t));
    if(plural&&!literal.includes(stem))literal.push(stem);
    const w=vector(words,data);
    const similarity=v.length&&v.length===w.length?v.reduce((n,x,i)=>n+x*w[i],0):0;
    // A shared input can appear in several procedures. Prefer the procedure
    // that both writes the requested module and runs its named check.
    const concept=t=>aliases.get(t)??t;
    const bag=new Set(words.map(concept));
    for(const term of bag)frequency.set(term,(frequency.get(term)||0)+1);
    const related=q.filter(t=>!words.includes(t)&&bag.has(concept(t)));
    const targets=s.steps.filter(step=>step.action==='write').map(step=>step.file);
    const exact=Number(targets.some(file=>literals.has(file)))+
      Number(commandText.includes(' '+s.command+' '))+
      Number(s.command.split(' ').some(file=>file.includes('.')&&literals.has(file)));
    if(codes.some(code=>!words.includes(code)&&!s.docKeys?.includes(digest('doc/'+code))&&
      !phrases(s).some(p=>p.includes(digest('topic/'+code)))&&
      evidence(s).filter(o=>o.terms?.includes(digest('topic/'+code))).length<2))return false;
    if(!exact&&!identifier){
      // "Resize the panel" must not borrow "resize pictures" solely from a verb.
      // Let an explicit UI path or its documentation confirm the component.
      if(surfaces.length&&!surfaces.some(w=>words.includes(w)||s.docKeys?.includes(digest('doc/'+w))))return false;
      if(versionControl&&bag.has('payment')&&!words.some(w=>['git','branch','repository','commit','worktree'].includes(w)))return false;
    }
    const writes=new Set(targets.flatMap(file=>tokens(path.basename(file))).map(concept));
    const tests=new Set(tokens(s.command.split(' ').slice(1).map(x=>path.basename(x)).join(' ')).map(concept));
    const versionMatch=Boolean(versionField&&testStem(s.command)===versionField&&targets.length===1&&
      path.parse(targets[0]).name===versionField&&/\bSemVer\b/i.test(sourceBytes(root,targets[0])?.toString('utf8')||''));
    const direct=q.some(t=>writes.has(concept(t))&&tests.has(concept(t)));
    const observations=evidence(s);
    const shared=topics.filter(key=>observations.filter(o=>Array.isArray(o.terms)&&o.terms.includes(key)).length>=2);
    const learned=shared.length>=2&&observations.filter(o=>Array.isArray(o.terms)&&shared.every(k=>o.terms.includes(k))).length>=2;
    const taught=phrases(s).some(words=>words.every(word=>topics.includes(word)));
    const overlap=Array.isArray(s.docKeys)?docQuery.filter(k=>s.docKeys.includes(k)).length:0;
    const agreement=overlap?2*overlap/(docQuery.length+s.docKeys.length):0;
    const qualified=qualifiers.every(key=>!s.docKeys?.includes(key)||docQuery.includes(key));
    const nameWords=targets.length===1?conceptsFor(path.parse(targets[0]).name):[];
    const aligns=nameWords.length>0&&nameWords.every(w=>requestWords.includes(w));
    const distinctive=overlap>=2&&(
      (aligns&&overlap>=docQuery.length*.5&&agreement>=.38)||
      (overlap>=3&&overlap===docQuery.length)||
      (overlap>=3&&overlap>=docQuery.length*.75&&nameWords.some(w=>requestWords.includes(w)))||
      (nameWords.length>=2&&aligns&&requestWords.includes('case')));
    // A module name and its documented object can jointly identify a short
    // request even when the description uses a different verb.
    const objectMatch=aligns&&requestWords.length>=2&&requestWords.length<=5&&
      requestWords.some(w=>!nameWords.includes(w))&&requestWords.every(w=>
        nameWords.includes(w)||s.docKeys?.includes(digest('doc/'+w)));
    const documented=versionMatch||qualified&&(objectMatch||distinctive||overlap>=2&&overlap>=docQuery.length*.6&&
      agreement>=(overlap>=3 ? .48 : .6));
    const coverage=overlap/(docQuery.length||1);
    const bonus=(direct?2:0)+(learned?3:0)+(taught?6:0)+
      (documented?agreement*22+coverage*12+(aligns?4:0)+(versionMatch?18:0):0)+(similarity>=.8?similarity:0);
    // Files read for context can be common to otherwise unrelated workflows.
    const targetTerms=new Set(tokens([s.label,...targets].join(' ')).map(concept));
    const targetMatch=plural||q.some(t=>targetTerms.has(concept(t))||tests.has(concept(t)));
    const inputOnly=!targetMatch&&!learned&&!taught&&!exact&&!documented&&Boolean(literal.length||related.length);
    const sem=neural.get(s.id);
    if(!identifier&&!exact&&!literal.length&&!related.length&&!bonus&&!sem)return false;
    const weak=!identifier&&!exact&&!learned&&!taught&&!documented&&(plural||weakOverlap(q,[...literal,...related],s.docKeys?.length>0));
    let corroborated=false;
    if(weak&&targets.length===1&&!inputOnly&&!misses(s)&&requestWords.length>=2){
      const file=targets[0];
      if(!context.has(file))context.set(file,sourceTerms(sourceBytes(root,file)?.toString('utf8')||''));
      corroborated=supportingTest(request,s.command,targets,context.get(file));
    }
    const blocked=Boolean(blockedKey&&Array.isArray(s.blocked)&&s.blocked.includes(blockedKey));
    scores.set(s.id,{exact,identifier,blocked,cost:costSignal(s.samples,prompt),weak:weak&&!corroborated,literal,related,
      bonus:bonus+(corroborated?3:0),inputOnly,similarity:sem?.score,
      match:exact?'exact':taught?'taught':documented?'documentation':corroborated?'corroborated':literal.length?'keyword':related.length?'concept':learned?'history':sem?.match||'vector'});
    return true;
  });
  const idf=t=>1+Math.log((documents+1)/((frequency.get(aliases.get(t)??t)||0)+1));
  const sum=terms=>terms.reduce((n,t)=>n+idf(t),0);
  for(const s of matched){
    if(s.state!=='ready')continue;
    const {literal,related,bonus,...meta}=scores.get(s.id);
    // Keep custom vectors searchable but never let them trigger a hint alone.
    const lexical=literal.length||related.length||bonus>=1?4*sum(literal)+2*sum(related)+bonus:0;
    results.push({...s,...meta,lexical});
  }
  // Include non-current symbol matches as a veto, never as fallback candidates.
  return {rows:fuse(results),namedIds};
}
const units=s=>Math.ceil(Buffer.byteLength(s)/4);
// Match a complete file-scope instruction, never "only run" or "edit only X".
export function stripFileScope(text,counts=[]){
  const scope=/\b(?:edit|change|update|modify)\s+(?:only\s+(?:the\s+)?(?:(one|two|three|four|[1-4])\s+)?(?:implementation|source)\s+(files?)|(?:the\s+)?(?:implementation|source)\s+(files?)\s+only)(?=[.!?](?:\s|$)|\s*$)/gi;
  return text.replace(scope,(_,number,pre,post)=>{
    const key=number?.toLowerCase();
    if(key)counts.push(Number(({one:1,two:2,three:3,four:4})[key]||key));
    if((pre||post).toLowerCase()==='file')counts.push(1);
    return '';
  });
}
// Strip only a trailing constraint on edits, never a restriction on testing.
export function scopedTask(prompt){
  const core=prompt.replace(/(?:,?\s+)(?:(?:without (?:changing|editing|modifying)|(?:do not|don['’]t) (?:change|edit|modify|touch)) (?:the )?(?:api|ui|docs?|documentation|readme|styles?|css)|only)[.!]?\s*$/i,'');
  if(core===prompt||!/^\s*(?:fix|repair|update|change|implement|refactor|improve)\s+[\w./-]+(?: +[\w./-]+){0,6}$/i.test(core)||
     /\b(?:no|not|never|skip|avoid|except|without|only|instead|why|ignore|stop|explain|read-only|disable|bypass|and|or)\b/i.test(core))return prompt;
  return core;
}
export function intentAllowed(prompt){
  // A restriction on which files to edit still allows a reminder about tests.
  const intent=stripFileScope(prompt).replace(/\b(?:edit|change|update|use apply_patch on) (?:the )?(?:implementation|source files?) only(?=[.!?]|$)/gi,'')
    .replace(/\b(?:no (?:package )?installs?|without installing (?:packages|dependencies)|do not install (?:packages|dependencies))(?=\s*(?:[,.!?\n]|$))/gi,'')
    .replace(/\bwith no (?:count|arguments?|inputs?|parameters?|options?|values?)\b/gi,'')
    .replace(/\binstead of (?:(?:one|two|three|zero|\d+)\b|(?:being )?(?:rounded|truncated|floored|ignored|removed|added)\b)/gi,'');
  const action=/\b(?:fix|edit|modify|debug|repair|implement|add|update|investigate|resolve|diagnose|troubleshoot|correct|restore|refactor|revise|improve|change|address)\b/i;
  const symptom=/\b(?:cannot|can['’]t|unable to|keeps? failing|crashes|stopped working|is broken|fails when|times out|timed out)\b/i;
  const text=intent.toLowerCase().replace(/\s+/g,' ').trim();
  const blockedTests=/\b(?:no|not|never|don['\u2019]t|skip|avoid|without|stop|shouldn['\u2019]t) (?:(?:also |ever )?run(?:ning)? |perform(?:ing)? |execut(?:e|ing) |do(?:ing)? )?(?:(?:the|any|all|unit|integration|automated|extra|new) )*(?:tests?|testing|checks?|checking|verification|validation|linting|lint)\b/;
  const blockedEdits=/\b(?:read[- ]only|only (?:explain|describe|summarize)|explain only|instead of (?:editing|changing|modifying)|leave [\w./-]+ alone|ignore the first request|no (?:code )?(?:edits?|changes?|modifications?)|(?:not|never|don['\u2019]t|without|avoid|skip) (?:mak(?:e|ing) (?:any )?changes|edit(?:ing)?|chang(?:e|ing)|modify(?:ing)?|touch(?:ing)?|fix|update|implement))\b(?! (?:the )?(?:api|ui|docs?|documentation|readme|styles?|css)\b)/;
  if(/(?:^|[.!;]\s*)skip [\w./-]+[.!]?$/i.test(text)||blockedTests.test(text)||blockedEdits.test(text)||/\b(?:not|don['\u2019]t|without)\b[^.!?;]*\bor run (?:tests|checks)\b/.test(text))return false;
  return text.split(/[?!;]|\.(?=\s|$)/).some(part=>{
    const clause=part.trim();
    if(/^(?:why|how|what|when|where|who|which|does|is|should|explain|describe|summarize)\b/.test(clause))return false;
    return action.test(clause)||symptom.test(clause);
  });
}
function selectCandidate(root,prompt,exists,semantic=[]){
  if(!intentAllowed(prompt))return {reason:'No clear implementation request'};
  const {rows,namedIds}=rankEvidence(root,prompt,exists,semantic);
  const named=(prompt.replaceAll('\\','/').match(/[\w./-]+/g)||[])
    .some(t=>isName(t.replace(/^\.\//,'').replace(/[.]+$/,'')));
  if(named&&!rows.some(r=>r.exact))return {reason:'No ready workflow for the named file',reviewOnly:true};
  if(!named&&namedIds.size){
    let choices=rows.filter(r=>r.identifier);
    // Later checks inherit earlier edits in the same trace. Disambiguate
    // only a verified prefix with its own test and an observed successor.
    if(choices.length===2&&namedIds.size===2){
      const direct=choices.filter(s=>s.writes.length===1&&testStem(s.command)===symbolOf(prompt));
      const a=direct[0],b=choices.find(s=>s!==a);
      if(direct.length===1&&b.writes.length>1&&testStem(b.command)!==testStem(a.command)&&
         a.steps.every((s,i)=>s.file===b.steps[i]?.file&&s.action===b.steps[i]?.action)){
        const current=compositionRows(root,exists,prompt).filter(s=>namedIds.has(s.id)&&!s.denied&&!s.misses&&
          !s.outcomes.quiet&&s.outcomes.history.at(-1)!=='failed'&&s.confidence>=65);
        if(sequences(current).some(e=>e.from===a.id&&e.to===b.id))choices=direct;
      }
    }else if(namedIds.size!==1)choices=[];
    if(choices.length!==1)
      return {reason:'Named symbol is unavailable or ambiguous',reviewOnly:true};
    const best=choices[0];
    if(rows.some(r=>r.inputOnly&&r.lexical>=best.lexical))
      return {reason:'Shared workflow input. Review manually.',reviewOnly:true};
    if(semantic.some(s=>s.id!==best.id&&s.score>=.75&&s.score>(best.similarity||0)))
      return {reason:'Symbol and semantic evidence disagree',reviewOnly:true};
    return {best:{...best,match:best.match==='taught'?'taught':'identifier'}};
  }
  if(!named&&semantic.some(s=>s.score>=.75&&!rows.some(row=>row.id===s.id))&&
    !rows.some(r=>r.similarity>=.75))return {reason:'Matching evidence changed. Review manually.',reviewOnly:true};
  const result=choose(rows);
  if(result.best?.weak&&!(result.best.similarity>=.83))
    return {reason:'A single shared word needs stronger evidence',reviewOnly:true};
  return result;
}
export function selectProcedure(root,prompt,exists,semantic=[]){
  const result=selectCandidate(root,prompt,exists,semantic);
  const best=result.best;
  if(best?.blocked)return {reason:'Prior negative feedback for this request',reviewOnly:true};
  if(best?.cost==='higher')return {reason:'Repeated higher metered usage for this exact task',reviewOnly:true};
  if(best?.outcomes.history.at(-1)==='failed')
    return {reason:'Last suggested check failed',reviewOnly:true};
  if(best?.outcomes.quiet)
    return {reason:'Last three reminders went unused',reviewOnly:true};
  return result;
}
export function decision(root,prompt,exists,semantic=[]){
  const limit=budget(root);
  if(limit===0)return {reason:'Reminders disabled',reviewOnly:true};
  const core=scopedTask(prompt);
  const selection=selectProcedure(root,core,exists,semantic);
  if(!selection.best)return core===prompt?selection:{...selection,reviewOnly:true};
  const hint=offerFor(root,core,selection.best,limit);
  if(core===prompt)return hint;
  const cmd=selection.best.command;
  if(!hint.ctx||!trailingTest(cmd)||!hint.ctx.includes(cmd))return {reviewOnly:true,reason:'No verified test in scope'};
  const ctx='Prior check: '+cmd;
  if(units(ctx)>limit||units(ctx)>units(hint.ctx))return {reviewOnly:true,reason:'Check exceeds hint budget'};
  return {ctx,estimatedHint:units(ctx),id:hint.id};
}
export function trailingTest(cmd){
  return valid(cmd)&&(!/^(?:npm|bun|pnpm|yarn) run /.test(cmd)||/\brun test(?::|$)/.test(cmd));
}
export function neighborTest(best,rows){
  if(trailingTest(best.command))return;
  const files=new Set(best.steps.map(x=>x.file)),scores=new Map();
  for(const s of rows){
    if(s.state!=='ready'||s.id===best.id||s.misses||s.outcomes?.quiet||s.outcomes?.history.at(-1)==='failed'||
      !trailingTest(s.command)||!s.steps.some(x=>files.has(x.file)))continue;
    scores.set(s.command,(scores.get(s.command)||0)+s.support);
  }
  const sorted=[...scores].sort((a,b)=>b[1]-a[1]);
  if(sorted.length&&sorted[0][1]!==sorted[1]?.[1])return sorted[0][0];
}
export function offerFor(root,prompt,best,limit=budget(root)){
  const {benefit,ceiling}=allowance(best,limit);
  // Opening the edit target is implicit. Keep distinct prerequisite reads.
  const ordered=best.steps.filter(x=>x.action==='write'||!best.writes.includes(x.file))
    .map(x=>(x.action==='write'?'edit ':'read ')+x.file);
  let ctx='Prior: '+[...ordered,best.command].join(' → ');
  const warning=best.recovery?(best.recovery.command===best.command?
    ' Previously failed before edits.':' After failure of '+best.recovery.command+'.'):'';
  if(warning&&units(ctx+warning)+5<benefit&&units(ctx+warning)<=limit)ctx+=warning;
  if(units(ctx)+5>=benefit||units(ctx)>limit||best.misses){
    ctx='Prior: '+[...new Set([...best.writes,...best.reads])].slice(0,3).join(', ')+' → '+best.command;
  }
  const supplied=new Set((prompt.replaceAll('\\','/').match(/[\w./-]+/g)||[]).map(t=>t.replace(/^\.\//,'').replace(/[.]+$/,'')));
  const test=best.command.split(' ').find(x=>/\.(?:[cm]?js|py)(?:::|$)/.test(x))?.split('::')[0];
  if(test&&supplied.has(test))
    return {id:best.id,reason:'Test already supplied',reviewOnly:true};
  if(best.writes.length&&best.writes.every(f=>supplied.has(f)))ctx='Prior check: '+best.command;
  if(best.identifier&&best.steps.length===1&&best.writes.length===1&&!best.recovery&&
     path.parse(best.writes[0]).name===testStem(best.command)&&!supplied.has(best.writes[0])){
    const file=best.writes[0],bytes=sourceBytes(root,file);
    const target=bytes?location(file,bytes.toString('utf8'),prompt):file;
    ctx=target+' → '+best.command;
  }
  if((units(ctx)>ceiling||best.match==='corroborated')&&testStem(best.command)&&!best.recovery)
    ctx='Prior check: '+best.command;
  if(best.writes.length===1&&ctx.includes('edit '+best.writes[0])){
    const file=best.writes[0],bytes=sourceBytes(root,file);
    if(bytes){
      const pointed=ctx.replace('edit '+file,'edit '+location(file,bytes.toString('utf8'),prompt));
      if(units(pointed)<=ceiling)ctx=pointed;
    }
  }
  if(!trailingTest(best.command)&&!/\b(?:only|skip|without|avoid|never|no|not)\b/i.test(prompt)){
    const suggested=neighborTest(best,library(root,available));
    if(suggested&&!prompt.includes(suggested)&&!prompt.includes(suggested.split(' ').at(-1))){
      const extra='\nRelated test: '+suggested;
      if(units(ctx+extra)<=ceiling)ctx+=extra;
    }
  }
  for(const c of best.avoid||[]){
    const extra='\nAvoid: '+c;
    if(!prompt.includes(c)&&!ctx.includes(c)&&units(ctx+extra)<=ceiling)ctx+=extra;
  }
  const cost=units(ctx);
  const offer={id:best.id,match:best.match,ranks:best.ranks,costSignal:best.cost,similarity:best.similarity===undefined?undefined:Number(best.similarity.toFixed(3)),
    confidence:best.confidence,estimatedHint:cost,estimatedAvoided:benefit,ceiling,
    level:ctx.startsWith('Prior check:')?'check':'route'};
  if(prompt.includes(best.command)||cost>ceiling)
    return {...offer,reviewOnly:true,reason:'Low expected benefit or details already supplied'};
  return {...offer,reason:'Verified project match',ctx};
}
function validUsage(u){
  return u&&[u.input,u.output,u.cached,u.commands].every(n=>Number.isSafeInteger(n)&&n>=0)&&u.cached<=u.input;
}
export function metric(root,row,kind,before,after,usage){
  try{
    const db=init(root),time=Date.now(),session=digest(String(row.session_id||'manual')).slice(0,12);
    const line={time,session,kind,before,after};
    if(kind==='turn'&&validUsage(usage))line.usage=usage;
    if(kind==='follow')line.follow=usage;
    const file=path.join(db,new Date(time).toISOString().slice(0,10)+'.metrics');
    if(fs.existsSync(file)&&!fs.lstatSync(file).isFile())return;
    fs.appendFileSync(file,JSON.stringify(line)+'\n',{mode:0o600});
  }catch{}
}
export function stats(root){
  const db=init(root),groups=new Map();
  for(const f of fs.readdirSync(db).filter(f=>/^\d{4}-\d\d-\d\d\.metrics$/.test(f))){
    const file=path.join(db,f),st=fs.lstatSync(file);
    if(!st.isFile()||st.size>8388608)continue;
    for(const line of fs.readFileSync(file,'utf8').split('\n')){
      if(!line)continue;
      let item;try{item=JSON.parse(line)}catch{continue}
      const {session,before,after,kind}=item||{};
      if(!/^[a-f0-9]{12}$/.test(session)||![before,after].every(n=>Number.isSafeInteger(n)&&n>=0))continue;
      const date=f.slice(0,10),key=date+session;
      const row=groups.get(key)||{date,session,before:0,after:0,hints:0,events:0};
      if(kind==='follow'&&item.follow)row.follow=item.follow;
      if(kind==='loop')row.loops=(row.loops||0)+1;
      if(kind==='turn'&&validUsage(item.usage)){
        row.usage??={input:0,output:0,cached:0,commands:0,turns:0};
        for(const field of ['input','output','cached','commands'])row.usage[field]+=item.usage[field];
        row.usage.turns++;
      }
      row.before+=before;row.after+=after;row.hints+=Number(kind==='hint');row.events++;
      groups.set(key,row);
    }
  }
  return [...groups.values()].sort((a,b)=>b.date.localeCompare(a.date)).map(r=>({...r,estimatedNetTokens:Math.round((r.before-r.after)/4)}));
}
export function prune(root,apply=false,now=Date.now()){
  const db=init(root);let count=0;
  for(const f of fs.readdirSync(db)){
    let limit;
    if(/^[a-f0-9]{64}\.(trace|turn|shown|baseline|read|window|repeat)$/.test(f))limit=day;
    else if(['project.json','import.json'].includes(f))limit=7*day;
    else if(/^[a-f0-9]{16}\.skill$|^\d{4}-\d\d-\d\d\.metrics$/.test(f))limit=age;
    else if(/^[a-f0-9]{64}\.json$/.test(f)){
      const file=path.join(db,f);
      if(now-fs.lstatSync(file).mtimeMs<=age)continue;
      if(!hex.test(load(file,{})?.session))continue;
      limit=age;
    }else continue;
    const file=path.join(db,f),st=fs.lstatSync(file);
    if(!st.isFile()||now-st.mtimeMs<=limit)continue;
    if(apply)fs.unlinkSync(file);
    count++;
  }
  return {count,removed:apply};
}
