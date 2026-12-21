import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {signature} from './procedures.mjs';
import {pair,testPath} from './team.mjs';
import {digest} from './events.mjs';
import {init,available} from './engine.mjs';
import {safeFile,uniqueModule,titleSource} from './project.mjs';
import {dependencies,intentAllowed} from './library.mjs';
import {ignored} from './location.mjs';
import {parseTranscript} from './transcripts.mjs';

function recent(base){
  const files=[],queue=[base];
  let seen=0;
  while(queue.length&&seen<6000){
    const dir=queue.pop();
    try{
      if(!fs.lstatSync(dir).isDirectory()||path.relative(dir,fs.realpathSync(dir)))continue;
      for(const ent of fs.readdirSync(dir,{withFileTypes:true})){
        if(++seen>6000)break;
        if(ent.isSymbolicLink())continue;
        const file=path.join(dir,ent.name);
        if(ent.isDirectory()&&path.relative(base,file).split(path.sep).length<=4)queue.push(file);
        if(!ent.isFile()||!ent.name.endsWith('.jsonl'))continue;
        const st=fs.lstatSync(file);
        if(st.nlink===1&&st.size<=8*1024*1024)files.push({file,time:st.mtimeMs,size:st.size,
          stamp:digest([st.size,st.mtimeMs,st.ctimeMs,st.ino,st.dev].join('/'))});
      }
    }catch{/* Ignore unreadable folders. */}
  }
  return files.sort((a,b)=>b.time-a.time).slice(0,100);
}


const week=7*86400000;
const fileFor=root=>path.join(root,'.repostride','history.json');
function snapshot(root){
  try{
    const f=fileFor(root),s=fs.lstatSync(f);
    if(!s.isFile()||s.nlink!==1||s.size>5*1024*1024||!fs.lstatSync(path.dirname(f)).isDirectory())return;
    const data=JSON.parse(fs.readFileSync(f,'utf8'));
    if(data.schema===10&&data.project===digest(root)&&Array.isArray(data.logs)&&Array.isArray(data.routines))return data;
  }catch{}
}

// Fingerprint current inputs at first observation. A log is historical
// evidence only. We cannot establish which revision originally passed.
function fingerprint(root,steps){
  if(!Array.isArray(steps)||!steps.length||steps.length>16)return;
  const inputs=[],hashes=[];
  for(const s of steps){
    const check=s.action==='check';
    if(!check&&!['read','edit'].includes(s.action))return;
    const file=check?testPath(s.command):s.file;
    const entry=safeFile(root,file);
    if(!entry)return;
    const hash=check?signature(root,s.command):digest(fs.readFileSync(entry.file));
    if(!hash)return;
    hashes.push(hash);inputs.push({file});
  }
  return digest(JSON.stringify([steps,hashes,dependencies(root,inputs)]));
}
function summarize(root,format,raw,prior){
  const result=parseTranscript(root,format,raw);
  if(!result)return {};
  const {session,failures}=result;
  const links=new Map(),routes=new Map();
  const old=prior?.session===session?prior:null;
  for(const {source,test} of result.links){
    const row=old?.links?.find(r=>r.source===source&&r.test===test)??pair(root,source,test);
    if(row)links.set(source+'|'+test,row);
  }
  if(session)for(const steps of result.routes){
    const key=digest(JSON.stringify(steps));
    const stamp=old?.routes?.find(r=>r.key===key)?.stamp??fingerprint(root,steps);
    if(stamp)routes.set(key,{key,stamp,steps});
  }
  return {session,content:digest(raw),links:[...links.values()],routes:[...routes.values()],failures};
}
function combine(logs){
  const workflows=new Map(),pairs=new Map(),blocked=new Set();
  for(const log of logs)for(const test of log.failures||[])blocked.add(test);
  function add(map,key,item,id){
    if(!map.has(key))map.set(key,{item,sessions:new Set()});
    map.get(key).sessions.add(id);
  }
  for(const log of logs){
    for(const link of log.links||[]){
      if(!blocked.has(link.test))add(pairs,JSON.stringify(link),link,log.session||log.content);
    }
    for(const r of log.routes||[]){
      if(log.session&&!r.steps.some(s=>s.action==='check'&&blocked.has(testPath(s.command))))
        add(workflows,r.key+r.stamp,r,log.session);
    }
  }
  const candidates=Array.from(pairs.values(),({item,sessions})=>({...item,history:0,
    evidence:['history (review only) · '+sessions.size+' log'+(sessions.size===1?'':'s')]})).slice(0,500);
  const routines=Array.from(workflows.values(),({item,sessions})=>({...item,support:sessions.size}))
    .sort((a,b)=>b.support-a.support).slice(0,200);
  return {candidates,routines};
}

export function discoverHistory(root,save=false,env=process.env){
  root=fs.realpathSync.native(root);
  const home=os.homedir(),logs=[],old=snapshot(root);
  const cache=new Map(old?.logs.map(row=>[row.key,row]));
  const stats={parsed:0,reused:0,skipped:0,claude:0,codex:0};
  let bytes=0;
  for(const [format,base,sub] of [
    ['codex',env.CODEX_HOME||path.join(home,'.codex'),'sessions'],
    ['claude',env.CLAUDE_CONFIG_DIR||path.join(home,'.claude'),'projects']
  ]){
    if(!path.isAbsolute(base))continue;
    let remaining=32*1024*1024;
    for(const entry of recent(path.join(base,sub))){
      if(entry.size>remaining){stats.skipped++;continue}
      remaining-=entry.size;
      const key=digest(format+'/'+entry.file),prior=cache.get(key);
      try{
        let log=prior;
        if(!prior||prior.stamp!==entry.stamp){
          stats.parsed++;
          const raw=fs.readFileSync(entry.file,'utf8');
          const st=fs.lstatSync(entry.file);
          if(st.size!==entry.size||st.mtimeMs!==entry.time||st.nlink!==1||!st.isFile())throw Error('Log changed');
          log={key,stamp:entry.stamp,...summarize(root,format,raw,prior)};
        }else stats.reused++;
        bytes+=Buffer.byteLength(JSON.stringify(log));
        if(bytes>1800000){stats.skipped++;continue}
        logs.push(log);
        if(log.content)stats[format]++;
      }catch{stats.skipped++}
    }
  }
  const {candidates,routines}=combine(logs);
  const data={schema:10,project:digest(root),time:Date.now(),logs,candidates,routines};
  if(save){
    const db=init(root),dest=fileFor(root);
    const same=old&&old.time<=data.time&&data.time-old.time<86400000&&JSON.stringify(old.logs)===JSON.stringify(logs);
    if(!same){
      const tmp=path.join(db,randomUUID()+'.tmp'),payload=JSON.stringify(data);
      if(Buffer.byteLength(payload)>5*1024*1024)throw Error('History index too large');
      fs.writeFileSync(tmp,payload,{flag:'wx',mode:0o600});
      fs.renameSync(tmp,dest);
    }
  }
  return {saved:save,verified:false,stats,
    links:candidates.map(({source,test})=>({source,test})),routines:review(root,data)};
}

function review(root,data,source){
  if(!data||!Number.isSafeInteger(data.time)||data.time>Date.now()||Date.now()-data.time>week)return [];
  const results=[];
  for(const r of data.routines.slice(0,200)){
    try{
      if(!Number.isInteger(r.support)||r.support<1||r.support>200)continue;
      if(source&&!r.steps.some(s=>s.action==='edit'&&s.file===source))continue;
      if(!r.stamp||fingerprint(root,r.steps)!==r.stamp)continue;
      const steps=r.steps.map(s=>s.action==='check'?{action:'check',command:s.command}:{action:s.action,file:s.file});
      results.push({steps,support:r.support,verified:false});
    }catch{}
  }
  return results;
}
export function savedHistory(root){
  root=fs.realpathSync.native(root);
  return review(root,snapshot(root));
}
export function historyHint(root,prompt,limit){
  if(!limit||!intentAllowed(prompt)||prompt.length>256)return;
  // Require one unambiguous source and no other instructions. A path-only
  // reminder cannot inject arbitrary historical command arguments.
  const match=/^(?:please\s+)?(?:fix|update|repair|debug|refactor|edit|modify)\s+((?:\.\/)?[\w./-]+\.(?:[cm]?[jt]sx?|py))[.!]?$/i.exec(prompt.trim());
  root=fs.realpathSync.native(root);
  const data=snapshot(root);
  if(!data?.routines.length)return;
  const plain=/^(?:please\s+)?(?:fix|update|repair|debug|refactor|edit|modify)\s+(?:the\s+)?([\w-]+)(?:\s+bug)?[.!]?$/i.exec(prompt.trim());
  if(!match&&/\b(?:and|or|then|except|instead|leave|exclude)\b|[\\/]|[a-z]\.[a-z]/i.test(prompt))return;
  const source=match?match[1].replace(/^\.\//,''):(plain&&uniqueModule(root,plain[1]))||titleSource(root,prompt);
  if(!source)return;
  const rows=review(root,data,source);
  if(rows.length!==1||rows[0].support<2)return;
  const {steps,support}=rows[0];
  if(steps.some(s=>s.action==='edit'&&s.file!==source))return;
  const checks=steps.filter(s=>s.action==='check');
  if(!checks.length||checks.length>3||checks.some(s=>!available(s.command.split(' ')[0])))return;
  const tests=[...new Set(checks.map(s=>testPath(s.command)))];
  const feedbackKey=digest(JSON.stringify(['past',source,tests]));
  if(ignored(root,feedbackKey))return;
  const ctx='Past checks (unverified): '+(match?'':source+' / ')+tests.join(', '),estimatedHint=Math.ceil(Buffer.byteLength(ctx)/4);
  if(estimatedHint<=Math.min(24,limit))return {ctx,estimatedHint,match:'past-checks',source,test:tests[0],tests,
    feedbackKey,reason:'Matching completed checks in '+support+' distinct sessions',verified:false};
}

export function watchHistory(root,notify,ms=60000,env=process.env){
  const refresh=()=>{
    try{notify(discoverHistory(root,true,env))}
    catch{notify({error:'History refresh failed. Check local access.'})}
  };
  refresh();
  const timer=setInterval(refresh,ms);
  return ()=>clearInterval(timer);
}

