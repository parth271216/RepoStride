import fs from 'node:fs';
import path from 'node:path';
import {digest,shellCommand} from './events.mjs';
import {searchGraph} from './search.mjs';

const parse=/^(node --test|python -m pytest|python3 -m pytest|pytest) ((?:[a-zA-Z0-9_][\w.-]*\/){0,6}[a-zA-Z0-9_][\w.-]*\.(?:js|mjs|cjs|py))$/;
const script=/^(npm|pnpm|yarn|bun) run ((?:build|check|lint|typecheck|test)(?::[a-z0-9_-]{1,40}){0,2})$/;
const pythonTest=/^((?:python3? -m )?pytest) ((?:(?:-[qvxsr]{1,5}|--tb=(?:short|line|long|auto)) )*)((?:[A-Za-z0-9_][\w.-]*\/){0,9}[A-Za-z0-9_][\w.-]*\.py)((?:::[A-Za-z_]\w*){0,3})((?: (?:-[qvxsr]{1,5}|--tb=(?:short|line|long|auto)))*)$/;
const django=/^(python3?) tests\/runtests\.py ([A-Za-z_]\w*(?:\.[A-Za-z_]\w*){0,9})(?: (?:-v|--verbosity) [0-3])?(?: --parallel 1)?$/;
function targetInfo(cmd){
  const d=django.exec(cmd);
  if(d)return [cmd,d[1],'tests/runtests.py'];
  const m=pythonTest.exec(cmd);
  return m?[m[0],m[1],m[3]]:parse.exec(cmd);
}
export function valid(cmd){return typeof cmd==='string'&&cmd.length<=240&&!cmd.includes('..')&&!!(targetInfo(cmd)||script.test(cmd))}
export function normalize(command,root){
  let c=shellCommand(command);
  const cd=/^cd (?:'([^']+)'|"([^"]+)"|([A-Za-z0-9_./:\\-]+)) && (.+)$/.exec(c);
  if(cd){
    const d=cd[1]||cd[2]||cd[3];
    if(!root||path.resolve(root,d)!==path.resolve(root))return '';
    c=cd[4];
  }
  return c.replace(/[ \t]+/g,' ').replace(/ (?:\.\/|\.\\)/g,' ').replaceAll('\\','/').replace(/^(npm|pnpm|bun|yarn) (test|run test)$/,'$1 run test');
}
const words=text=>new Set((text.toLowerCase().match(/[a-z0-9]{3,}/g)||[]).filter(x=>!['src','test','tests','spec','mjs','cjs','lib','app','run','python','node','packages','module','suite'].includes(x)));
export function signature(root,command){
  const isScript=script.test(command);
  const m=targetInfo(command)||script.exec(command);
  if(!m||!valid(command)||m[0]!==command)return;
  const [,runner,target]=m;
  if(!isScript&&(runner==='node --test')===target.endsWith('.py'))return;
  const hash=[process.platform,process.version];
  const required=isScript?['package.json']:[target];
  const d=django.exec(command);
  if(d){
    const parts=d[2].split('.');
    let found;
    while(parts.length){
      const base='tests/'+parts.join('/');
      found=[base+'.py',base+'/tests.py',base+'/__init__.py'].find(n=>fs.existsSync(path.join(root,n)));
      if(found)break;
      parts.pop();
    }
    if(!found)return;
    required.push(found);
  }
  for(const name of new Set([...required,'package.json','package-lock.json','pnpm-lock.yaml','yarn.lock','bun.lock','pyproject.toml','pytest.ini','requirements.txt','uv.lock'])){
    const file=path.join(root,name);
    if(!required.includes(name)&&!fs.existsSync(file)){hash.push(null);continue}
    try{
      const st=fs.lstatSync(file);
      if(!st.isFile()||st.size>4194304||!fs.realpathSync(file).startsWith(fs.realpathSync(root)+path.sep))return;
      const data=fs.readFileSync(file);
      if(isScript&&name==='package.json'&&typeof JSON.parse(data.toString()).scripts?.[target]!=='string')return;
      hash.push(digest(data));
    }catch{return}
  }
  return digest(JSON.stringify(hash));
}
export function observe(root,cmd,output,success){
  let command=normalize(String(cmd||''),root);
  // A display-only reporter flag on a failed run still invalidates the plain test.
  // Never turn a flagged success into evidence for a different invocation.
  if(success===false)command=command.replace(/^node --test --test-reporter(?:=| )(?:spec|tap) /,'node --test ');
  const stamp=signature(root,command);
  if(!stamp)return;
  return outcome(command,output,success,stamp);
}
export function outcome(command,output,success,stamp){
  const s=String(output).replace(/\x1b\[[0-9;]*m/g,'');
  const nodePassed=/^[ℹ#]\s+pass [1-9]\d*\s*$/m.test(s)&&/^[ℹ#]\s+fail 0\s*$/m.test(s);
  const passed=command.startsWith('node ')?nodePassed:django.test(command)?
    /^Ran [1-9]\d* tests? in [\d.]+s\s*$/m.test(s)&&/^OK(?: \([^\r\n]*\))?\s*$/m.test(s)&&!/^FAILED\b/m.test(s):
    /(?:^|[= ])\d*[1-9]\d* passed\b.*\bin [0-9.]+s/m.test(s);
  const named=script.exec(command)?.[2];
  const verified=named?(!named.startsWith('test')||nodePassed||passed||/\b[1-9]\d* passed\b/.test(s)):passed;
  // A contradictory positive summary cannot establish a new successful observation.
  const conflicts=(named===undefined||named.startsWith('test'))&&
    (/^[ℹ#]\s+fail [1-9]\d*\s*$/m.test(s)||/\b[1-9]\d*\s+(?:failed|errors?)\b/i.test(s));
  if(conflicts)success=false;
  if(success&&!verified)return;
  return {command,stamp,pass:success,time:Date.now()};
}
export function plans(root,logs,prompt='',exists=()=>true){
  const search=words(prompt),by=new Map();
  for(const log of logs)for(const e of log.events){
    const p=e.procedure;
    if(!p||typeof p.command!=='string'||!valid(p.command)||typeof p.pass!=='boolean'||!Number.isSafeInteger(p.time)||p.time>Date.now()+1000||Date.now()-p.time>30*86400000)continue;
    if(!by.has(p.command))by.set(p.command,[]);
    by.get(p.command).push({...p,id:log.id});
  }
  const list=[];
  for(const [cmd,history] of by){
    const [exe]=cmd.split(' ');
    const named=script.exec(cmd)?.[2];
    const kind=named?.split(':')[0]||'test';
    if(prompt&&!intent(prompt,kind))continue;
    const terms=words(named?named.split(':').slice(1).join(' '):(django.exec(cmd)?.[2]||targetInfo(cmd)[2]));
    const score=[...terms].filter(t=>search.has(t)).length;
    if(prompt&&!score&&(!named||named.includes(':')))continue;
    const stamp=signature(root,cmd);
    if(!stamp||!exists(exe))continue;
    const runs=history.filter(x=>x.stamp===stamp).sort((a,b)=>a.time-b.time);
    const failure=runs.filter(x=>!x.pass).at(-1)?.time??-1;
    const support=new Set(runs.filter(x=>x.pass&&x.time>failure).map(x=>x.id)).size;
    if(runs.length)list.push({command:cmd,kind,score,support,state:support>=2?'ready':failure>=0?'recheck':'learning'});
  }
  return list.sort((a,b)=>b.score-a.score||b.support-a.support);
}
const intents={
  test:/\b(tests?|testing|verify|pytest)\b/i,lint:/\blint(?:ing)?\b/i,build:/\bbuild(?:ing)?\b/i,
  typecheck:/\btype[- ]?check(?:ing)?\b/i,check:/(?<!type[ -])\bcheck\b/i
};
function intent(prompt,kind){
  return intents[kind].test(prompt)||(kind==='test'&&intents.check.test(prompt));
}
// Index only observed contiguous paths. Pairwise edges alone cannot prove a longer route.
export function workflows(root,logs,exists,inventory=plans(root,logs,'',exists)){
  const nodes=new Map();
  for(const p of inventory){
    if(p.state==='ready')nodes.set(p.command,{stamp:signature(root,p.command),failure:-1});
  }
  const now=Date.now(),paths=new Map();
  function nodeFor(p){
    const node=nodes.get(p?.command);
    if(node?.stamp&&node.stamp===p.stamp&&Number.isSafeInteger(p.time)&&
      p.time>=now-2592000000&&p.time<=now+1000)return node;
  }
  for(const log of logs)for(const {procedure:p} of log.events){
    const node=nodeFor(p);
    if(node&&p.pass===false)node.failure=Math.max(node.failure,p.time);
  }
  for(const log of logs){
    let tail=[];
    for(const {procedure:p} of log.events){
      const node=nodeFor(p);
      if(!node||p.pass!==true||p.time<=node.failure){tail=[];continue}
      const prev=tail.at(-1);
      if(prev&&(p.request!==prev.request||p.time<prev.time||p.time-prev.time>=600000))tail=[];
      const repeat=tail.findIndex(x=>x.command===p.command);
      tail=tail.slice(repeat+1).slice(-4);
      tail.push(p);
      for(let i=0;i<tail.length-1;i++){
        const steps=tail.slice(i).map(x=>x.command);
        const key=JSON.stringify(steps);
        if(!paths.has(key))paths.set(key,{steps,sessions:new Set()});
        paths.get(key).sessions.add(log.id);
      }
    }
  }
  return [...paths].filter(([,p])=>p.sessions.size>=2).map(([key,p])=>({
    id:digest(key).slice(0,12),steps:p.steps,sessions:p.sessions.size
  })).sort((a,b)=>b.steps.length-a.steps.length||b.sessions-a.sessions||a.id.localeCompare(b.id));
}
export function sequenceGraph(root,logs,exists){
  return workflows(root,logs,exists).filter(p=>p.steps.length===2)
    .map(({steps:[from,to],sessions})=>({from,to,sessions}));
}
export function preflight(root,logs,scope,exists,propose=false){
  const inventory=plans(root,logs,'',exists);
  const ready=inventory.filter(p=>p.state==='ready').map(p=>p.command);
  const paths=workflows(root,logs,exists,inventory);
  const result=searchGraph(paths,ready,scope,propose);
  if(!result)return null;
  // Never present a partial preflight if another known check for this scope is missing.
  const suffix=':'+scope;
  for(const log of logs)for(const {procedure:p} of log.events){
    if(p&&typeof p.command==='string'&&script.test(p.command)&&p.command.endsWith(suffix)
      &&p.time>=Date.now()-30*86400000&&!result.steps.includes(p.command))return null;
  }
  return result;
}
function describe(route,brief){
  const body=route.steps.join(' → ');
  if(!brief)return 'Previous successful sequence: '+body+'. Check relevance first.';
  if(body.length<=180)return 'Passed: '+body;
  return 'Prior workflow available via repostride workflows '+route.id+' (inspect before use).';
}
export function guide(root,logs,prompt,exists,brief=false){
  prompt=prompt.replace(/[‘’]/g,"'");
  if(/\b(?:explain|typos?|proofread|won't|can't|shouldn't)\b/i.test(prompt))return '';
  // A separate read-only instruction does not negate an explicit test request.
  prompt=prompt.replace(/\b(?:do not|don't|never)\s+(?:modify|edit|change|touch|write)(?:\s+(?:any|the|project|source|tracked|local|my))*\s+files?\b/gi,'');
  if(!prompt.trim()||/\b(?:do not|don't|avoid|skip|never|without|except|no|not)\b/i.test(prompt))return '';
  prompt=prompt.trim().replace(/\btype[ -]checks?\b/gi,'typecheck');
  const goal=/^(?:please\s+)?(?:run\s+)?(?:the\s+)?(?:preflight|quality checks|usual checks)(?:\s+for)?\s+([a-z0-9_-]{1,40})[.!?]?$/i.exec(prompt);
  if(goal){
    const route=preflight(root,typeof logs==='function'?logs():logs,goal[1].toLowerCase(),exists);
    return route?describe(route,brief):'';
  }
  if(/\b(preflight|usual checks|quality checks)\b/i.test(prompt))return '';
  if(!['test','check','build','typecheck','lint'].some(k=>intent(prompt,k)))return '';
  if(typeof logs==='function')logs=logs();
  const items=plans(root,logs,prompt,exists);
  const kinds=Object.keys(intents).filter(k=>intents[k].test(prompt));
  if(kinds.length>1){
    if(/\b(before|after|first|last|prior|following|until|unless)\b/i.test(prompt))return '';
    const chosen=new Map();
    for(const k of kinds){
      const options=items.filter(i=>i.kind===k);
      const top=options[0];
      if(!top||top.state!=='ready'||options[1]?.score===top.score||prompt.includes(top.command))return '';
      chosen.set(top.command,k);
    }
    const matches=workflows(root,logs,exists).filter(p=>
      p.steps.length===chosen.size&&p.steps.every(cmd=>chosen.has(cmd)));
    if(matches.length!==1)return '';
    const route=matches[0];
    const positions=route.steps.map(cmd=>prompt.search(intents[chosen.get(cmd)]));
    if(positions.some((pos,i)=>i&&pos<positions[i-1]))return '';
    return describe(route,brief);
  }
  const best=items[0];
  if(!best||best.state!=='ready'||items[1]?.score===best.score||prompt.includes(best.command))return '';
  if(brief){
    const target=parse.exec(best.command)?.[2];
    if(target&&prompt.includes(target))return '';
    if(target&&best.command.startsWith('node --test ')&&/\.(test|spec)\.(js|cjs|mjs)$/.test(target))return target;
    return 'Passed: '+best.command;
  }
  return 'Previously passed here: '+best.command+'. Check relevance before running.';
}
