// Search verified contiguous routes. Prefix evidence prevents joining unrelated edges.
export function searchGraph(paths,ready,scope,allowProposal=false){
  if(!/^[a-z0-9_-]{1,40}$/.test(scope))return null;
  const split=cmd=>/^(npm|yarn|bun|pnpm) run (lint|typecheck|test|check|build):([a-z0-9_-]{1,40})$/.exec(cmd);
  const available=new Set(ready);
  const edges=new Map(),evidence=new Map();
  for(const path of paths){
    const parsed=path.steps.map(split);
    if(parsed.some(x=>!x||x[3]!==parsed[0][3]||x[1]!==parsed[0][1]))continue;
    const source=parsed[0][3];
    const steps=parsed.map(m=>m[1]+' run '+m[2]+':'+scope);
    if(steps.some(cmd=>!available.has(cmd)))continue;
    let from='';
    for(const cmd of steps){
      if(!edges.has(from))edges.set(from,new Set());
      edges.get(from).add(cmd);
      from=cmd;
    }
    const key=steps.join('\n');
    if(!evidence.has(key))evidence.set(key,new Map());
    evidence.get(key).set(source,path);
  }
  const matches=[];
  function walk(steps){
    const proof=evidence.get(steps.join('\n'));
    if(steps.length>=2){
      if(!proof)return;
      const prior=proof.get(scope);
      if(prior)matches.push({status:'verified',steps,sessions:prior.sessions,id:prior.id});
      else if(allowProposal&&proof.size>=2)matches.push({
        status:'proposal',steps,examples:[...proof.values()].map(x=>x.id).sort()
      });
    }
    if(steps.length===5)return;
    for(const cmd of edges.get(steps.at(-1)||'')||[]){
      if(!steps.includes(cmd))walk([...steps,cmd]);
    }
  }
  walk([]);
  // A unique full route must explain every shorter result, including its order.
  const best=matches.sort((a,b)=>b.steps.length-a.steps.length)[0];
  if(!best||matches.some(m=>!best.steps.some((_,i)=>
    m.steps.every((step,j)=>best.steps[i+j]===step))))return null;
  return best;
}
