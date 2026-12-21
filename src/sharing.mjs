import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {digest} from './events.mjs';
import {library,dependencies,trailingTest} from './library.mjs';
import {init,available} from './engine.mjs';
import {safeFile} from './project.mjs';
import {signature} from './procedures.mjs';
import {testPath,pair} from './team.mjs';

const limit=2*1024*1024;
function save(file,data){
  if(Buffer.byteLength(data)>limit)throw Error('Workflow file exceeds 2 MiB');
  const tmp=file+'.'+randomUUID();
  fs.writeFileSync(tmp,data,{mode:0o600,flag:'wx'});
  fs.renameSync(tmp,file);
}
function describe(root,route){
  if(!Array.isArray(route?.steps)||!route.steps.length||route.steps.length>32||
    !route.steps.some(s=>s.action==='write')||!trailingTest(route.command)||!signature(root,route.command))return;
  const steps=[];
  for(const {action,file} of route.steps){
    if(!['read','write'].includes(action)||!safeFile(root,file))return;
    steps.push({action,file});
  }
  const test=testPath(route.command);
  if(!test&&!/^(?:npm|pnpm|yarn|bun) run test(?::|$)/.test(route.command))return;
  const inputs=test?[...steps,{file:test}]:steps;
  const names=new Set([...inputs.map(s=>s.file),...Object.keys(dependencies(root,inputs))]);
  const files=[];
  for(const name of [...names].sort()){
    const e=safeFile(root,name);if(!e)return;
    files.push([name,digest(fs.readFileSync(e.file))]);
  }
  // Cross-platform manifest, independent of the exporting runtime.
  for(const name of ['package.json','package-lock.json','pnpm-lock.yaml','yarn.lock','bun.lock','pyproject.toml','pytest.ini','requirements.txt','uv.lock']){
    const f=path.join(root,name),st=fs.lstatSync(f,{throwIfNoEntry:false});
    if(!st)continue;
    if(!st.isFile()||st.nlink!==1||st.size>4194304)return;
    files.push([name,digest(fs.readFileSync(f))]);
  }
  return {schema:1,steps,command:route.command,files};
}
const filename=db=>path.join(db,'workflows.jsonl');
function read(file){
  const st=fs.lstatSync(file);
  if(!st.isFile()||st.nlink!==1||st.size>limit)throw Error('Invalid team file');
  return fs.readFileSync(file,'utf8');
}
export function exportWorkflows(root){
  const db=init(root),file=filename(db),rows=new Set();
  let skipped=0;
  for(const item of library(root,available)){
    if(item.state!=='ready'||item.misses||item.outcomes.quiet||item.outcomes.history.at(-1)==='failed')continue;
    const row=describe(root,item);
    if(!row){skipped++;continue}
    rows.add(JSON.stringify(row));
  }
  const output=[...rows].sort().map(line=>line+'\n').join('');
  if(fs.existsSync(file)){
    const prior=read(file);
    if(prior===output)return {exported:rows.size,skipped,unchanged:true};
    if(prior.trim()&&!rows.size)throw Error('No active workflows. Existing team file preserved.');
  }
  save(file,output);
  return {exported:rows.size,skipped,file:'.repostride/workflows.jsonl',next:'Review before git add -f -- .repostride/workflows.jsonl'};
}
export function importWorkflows(root){
  const db=init(root),lines=read(filename(db)).split(/\r?\n/).filter(Boolean);
  if(lines.length>1000)throw Error('Too many workflows');
  const seen=new Set(),candidates=[],routes=[];
  let skipped=0;
  for(const line of lines){
    try{
      const row=JSON.parse(line),local=describe(root,row);
      if(!local||JSON.stringify(local)!==JSON.stringify(row)||seen.has(JSON.stringify(local)))throw Error();
      seen.add(JSON.stringify(local));
      const test=testPath(local.command);
      if(test)for(const step of local.steps){
        if(step.action!=='write')continue;
        const link=pair(root,step.file,test);
        if(link)candidates.push({...link,history:0,evidence:['team workflow (review only)']});
      }
      routes.push(local);
    }catch{skipped++}
  }
  // No synthetic sessions. Only reviewable links and local fingerprints.
  save(path.join(db,'shared.json'),JSON.stringify({time:Date.now(),candidates,routes}));
  return {imported:routes.length,skipped,verified:false,routes:routes.map(({steps,command})=>({steps,command}))};
}
