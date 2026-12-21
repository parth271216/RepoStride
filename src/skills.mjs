import path from 'node:path';
import {compositionRows,graph,sequences,chain,intentAllowed,features,stripFileScope,importsBetween} from './library.mjs';
import {conceptsFor,shortName} from './query.mjs';
import {digest} from './events.mjs';
import {testStem} from './evidence.mjs';
import {available} from './engine.mjs';

export function reliable(s){
  const h=s.outcomes?.history||[];
  return !s.denied&&!s.misses&&!s.outcomes?.quiet&&h.at(-1)!=='failed'&&s.confidence>=65;
}
export function procedure(s){
  const writes=new Set(),needs=new Set(s.dependencies||[]);
  for(const step of s.steps||[]){
    if(step.action==='write')writes.add(step.file);
    else if(!writes.has(step.file))needs.add(step.file);
  }
  return {requires:[...needs],changed:[...writes],verify:s.command,recovery:s.recovery?.command,
    confidence:s.confidence,history:s.outcomes?.history||[],support:s.support};
}
export function skills(root,rows=compositionRows(root,available)){
  const eligible=rows.filter(reliable);
  const links=sequences(eligible);
  const dependencies=graph(rows).filter(e=>eligible.some(r=>r.id===e.from)&&eligible.some(r=>r.id===e.to));
  const nodes=eligible.map(s=>({id:s.id,check:s.command,writes:s.writes,...procedure(s)}));
  // A shared prefix is a reviewable pattern, not evidence of execution order.
  const prefixes=new Map();
  for(const s of eligible){
    for(let n=2;n<=Math.min(6,s.steps.length);n++){
      const steps=s.steps.slice(0,n),key=JSON.stringify(steps);
      if(!prefixes.has(key))prefixes.set(key,{steps,ids:[]});
      prefixes.get(key).ids.push(s.id);
    }
  }
  const repeated=new Map();
  for(const p of prefixes.values())if(p.ids.length>1){
    const key=p.ids.join(',');
    if((repeated.get(key)?.steps.length||0)<p.steps.length)repeated.set(key,p);
  }
  const variants=new Map();
  for(const row of eligible){
    if(!row.writes.length)continue;
    const key=JSON.stringify([row.command,[...row.writes].sort()]);
    if(!variants.has(key))variants.set(key,[]);
    variants.get(key).push(row);
  }
  const alternatives=[];
  for(const routes of variants.values()){
    if(routes.length<2)continue;
    const steps=new Map();
    for(const r of routes)for(const step of r.steps){
      const key=step.action+'/'+step.file;
      if(!steps.has(key))steps.set(key,{step,ids:[]});
      steps.get(key).ids.push(r.id);
    }
    const all=[...steps.values()];
    alternatives.push({check:routes[0].command,ids:routes.map(r=>r.id),
      shared:all.filter(x=>x.ids.length===routes.length).map(x=>x.step),
      varying:all.filter(x=>x.ids.length<routes.length),reviewOnly:true});
  }
  return {nodes,dependencies,links,prefixes:[...repeated.values()],alternatives};
}

const generic=new Set('index main app common base test tests spec utils utilsjs helper helpers shared default core service services data file src lib'.split(' '));
const useful=words=>words.filter(w=>!generic.has(w));
const action=/^(?:please\s+)?(?:fix|repair|debug|update|implement|add|change|improve|correct|restore|resolve|refactor|investigate|diagnose|revise|address)\s+/i;
const separator=/\s+(?:and|then|plus|with|alongside|including|&|\+)\s+|,\s*(?:and\s+)?/i;
export function compound(task){
  return task.length<=240&&action.test(task)&&intentAllowed(task)&&
    !/[\r\n/\\:;]|\w\.\w|\b(?:or|versus|vs|exclude|excluding|unrelated|leave|avoid|only|except|rather|before|after|until|unless|if)\b/i.test(task);
}
function topics(s){
  const check=useful(conceptsFor(testStem(s.command)));
  const files=s.writes.map(f=>useful(conceptsFor(path.parse(f).name)));
  const file=files.find(words=>words.length&&words.every(w=>check.includes(w)))||files[0];
  const label=useful(conceptsFor(s.label));
  return {file,check,label};
}
function rank(s,words){
  if(words.length===1&&shortName(words[0])){
    const key=words[0];
    return shortName(testStem(s.command))===key&&s.writes.some(f=>shortName(path.parse(f).name)===key)?10:0;
  }
  const {file,check,label}=s.lex;
  const covers=list=>list.length&&list.every(w=>words.includes(w));
  const named=covers(file)||covers(check)||covers(label);
  const docs=words.filter(w=>s.docs.has(digest('doc/'+w)));
  const past=words.filter(w=>features(w).some(k=>s.topics.has(k)));
  const evidence=new Set([...file,...check,...label,...docs,...past]);
  if(!words.every(w=>evidence.has(w)))return 0;
  if(!named&&(words.length<2||Math.max(docs.length,past.length)<words.length))return 0;
  if(words.length===1&&(!covers(check)||(!covers(file)&&file.length)))return 0;
  return 4*Number(!!covers(file))+4*Number(!!covers(check))+2*Number(!!covers(label))+
    2*docs.length+past.length;
}
const decline=reason=>({reason,reviewOnly:true});

// Map every part to one independently supported target. A dependency or
// repeated ordered check must connect the whole set before any hint is sent.
export function infer(root,task){
  if(task.length>4096||!intentAllowed(task))return;
  // Use the first sentence as a retrieval key. Restrictions, feedback and
  // the agent's instructions always use the complete request.
  const full=task.trim();
  const cut=full.search(/[.!?](?=\s)|[\r\n]/);
  const title=cut<0?full:full.slice(0,cut).trim();
  if(!compound(title))return;
  const body=title.replace(action,'').replace(/[.!?]$/,'');
  const clauses=body.split(separator);
  const explicit=clauses.length>1;
  if(cut>=0){
    if(!explicit)return;
    const counts=[];
      const detail=stripFileScope(full.slice(cut),counts)
        .replace(/(^|[.!?]\s+)check the fix locally(?: and reply briefly)?(?=\.|$)/gi,'$1');
    if(/\b(?:or|exclude|excluding|unrelated|leave|rather|before|after|until|unless|if|except|but|omit|cancel|disregard|defer|instead|restrict|limit|also|then|fix|repair|update|implement|refactor|edit|modify|change|delete|remove\s+(?:the\s+)?tests?)\b|(?:node\s+--test|pytest|npm\s+test)|\.(?:[cm]?[jt]sx?|py)\b/i.test(detail))
      return decline('Extra scope or instructions require review');
    if(counts.some(n=>n!==clauses.length))
      return decline('File scope conflicts with combined request');
  }
  const parts=clauses.map(p=>{
    const text=p.replace(action,''),name=shortName(text);
    return name?[name]:conceptsFor(text);
  });
  if(parts.length>4||parts.some(w=>!w.length||w.length>8)){
    if(explicit&&clauses.some(c=>/^[a-z]{2}$/i.test(c.trim())))return decline('Unclear short identifier');
    return;
  }
  if(!explicit&&parts[0].length<2)return;
  const rows=compositionRows(root,available,task);
  if(!rows.length||rows.length>512)return;
  const candidates=rows.filter(s=>s.writes.length&&s.writes.length<=3&&testStem(s.command))
    .map(s=>({...s,lex:topics(s)}));
  const score=new Map();
  function match(words){
    const key=words.join(' ');
    if(!score.has(key)){
      const best=candidates.map(s=>({s,n:rank(s,words)})).filter(x=>x.n).sort((a,b)=>b.n-a.n);
      score.set(key,best.length&&(!best[1]||best[0].n-best[1].n>=2)?best[0].s:null);
    }
    return score.get(key);
  }
  let selected;
  if(explicit){
    selected=parts.map(match);
    if(selected.some(s=>!s)){
      if(parts.some(w=>w.length===1&&shortName(w[0]))||selected.some(Boolean)&&!match(parts.flat()))
        return decline('Incomplete or ambiguous combination');
      return;
    }
  }else{
    const words=parts[0];
    if(match(words))return;
    const options=[];
    for(let i=1;i<words.length;i++){
      const a=match(words.slice(0,i)),b=match(words.slice(i));
      if(a&&b&&a!==b)options.push([a,b]);
    }
    if(options.length!==1)return;
    [selected]=options;
  }
  if(new Set(selected).size!==selected.length)return;
  if(!selected.every(reliable))return decline('Feedback or failure blocks this combination');
  const ids=new Set(selected.map(s=>s.id));
  const edges=[...graph(rows).map(e=>({...e,kind:'dependency'})),...sequences(rows)]
    .filter(e=>ids.has(e.from)&&ids.has(e.to));
  if(!edges.length)return decline('No supporting link between requested workflows');
  const reached=new Set([selected[0].id]);
  for(let i=0;i<selected.length;i++)for(const {from,to} of edges){
    if(reached.has(from)||reached.has(to)){reached.add(from);reached.add(to)}
  }
  if(reached.size!==selected.length)return decline('Disconnected workflows');
  // Later checks in one turn remember earlier writes too. Recover direct
  // imports that the graph of external inputs cannot see. Never use these
  // edges alone to qualify an otherwise disconnected combination.
  if(edges.some(e=>e.kind==='observed')){
    const owners=new Map();
    for(const s of selected){
      const files=s.writes.filter(f=>path.parse(f).name===testStem(s.command));
      if(files.length===1)owners.set(files[0],owners.has(files[0])?null:s.id);
    }
    for(const {file,input} of importsBetween(root,new Set(owners.keys()))){
      const from=owners.get(input),to=owners.get(file);
      if(from&&to&&!edges.some(e=>e.kind==='dependency'&&e.from===from&&e.to===to))
        edges.push({from,to,kind:'dependency',file:input});
    }
  }
  const explicitOrder=/\bthen\b/i.test(body);
  if(explicitOrder){
    const order=[...ids];
    if(edges.some(e=>order.indexOf(e.from)>order.indexOf(e.to)))return decline('Requested order conflicts with prior checks');
  }
  try{
    for(const s of selected)if(chain(rows,s.id).ordered.some(x=>!reliable(x)))return decline('Unreliable dependency');
  }catch(error){return decline(error.message)}
  const ordered=[];
  while(selected.length){
    const i=selected.findIndex(s=>!edges.some(e=>e.to===s.id&&selected.some(a=>a.id===e.from)));
    if(i<0)return decline('Conflicting procedure order');
    ordered.push(...selected.splice(i,1));
  }
  const checks=new Set(ordered.map(s=>s.command));
  if(checks.size!==ordered.length)return decline('Overlapping checks');
  const penalties=ordered.reduce((n,s)=>n+s.outcomes.penalty+2*s.outcomes.history.slice(-2).filter(v=>v==='unused').length,0);
  const ceiling=Math.min(65,ordered.length*20+(edges.some(e=>e.kind==='observed')?5:0))-penalties;
  return {status:'Inferred combination. Verify scope.',inferred:true,explicitOrder,ceiling,links:edges,
    stages:ordered.map(s=>({role:'target',id:s.id,steps:s.steps,check:s.command})),
    matches:ordered.map(s=>({id:s.id,support:s.support,confidence:s.confidence}))};
}

// Observing checks together supports recall, but doesn't require that order.
export function checkList(plan,labels){
  const ids=plan.stages.map(s=>s.id);
  const dependencies=(plan.links||[]).filter(e=>e.kind==='dependency'||(!e.kind&&e.file));
  const chain=ids.slice(1).every((id,i)=>dependencies.some(e=>e.from===ids[i]&&e.to===id));
  let list=labels.join(', ');
  if(plan.explicitOrder||chain)list=labels.join(' → ');
  else if(dependencies.length){
    // For a partial order, name each check once and reference only required edges.
    list=labels.map((label,i)=>(i+1)+') '+label).join(', ')+' ['+
      [...new Set(dependencies.map(e=>(ids.indexOf(e.from)+1)+'→'+(ids.indexOf(e.to)+1)))].join(', ')+']';
  }
  return list;
}
export function fitInferred(plan,limit){
  const ceiling=Math.min(limit,plan.ceiling,65);
  const checks=plan.stages.map(s=>s.check);
  const ids=plan.stages.map(s=>s.id);
  const direct=checks.map(c=>/^(node --test|(?:python3? -m )?pytest) ([\w./-]+)$/.exec(c));
  const common=direct.every(m=>m&&m[1]===direct[0][1]);
  const list=checkList(plan,common?direct.map(m=>m[2]):checks);
  const ctx=(common?'Checks ('+direct[0][1]+'): ':'Checks: ')+list;
  const estimatedHint=Math.ceil(Buffer.byteLength(ctx)/4);
  if(estimatedHint>ceiling)return decline('Combined checks exceed adaptive budget');
  return {ids,ctx,estimatedHint,ceiling,level:'check',
    match:'composition',reason:'Connected workflows cover the requested topics',links:plan.links};
}
