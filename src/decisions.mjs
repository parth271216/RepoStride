import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {digest} from './events.mjs';
import {intentAllowed} from './library.mjs';

// Keep approvals outside the checkout. A cloned file cannot grant itself
// permission to add instructions to the agent's prompt.
const key=/^[a-z][a-z0-9-]{1,31}$/;
const safe=t=>typeof t==='string'&&/^[\p{L}\p{N} .,_/@()'+:-]{3,112}$/u.test(t)&&
  !/https?:|password|secret|api.key|bearer|private.key|[a-z0-9_-]{32}/i.test(t);
function store(root){
  const home=process.env.REPOSTRIDE_DECISION_HOME||path.join(os.homedir(),'.repostride-decisions');
  return path.join(home,digest(fs.realpathSync(root))+'.json');
}
function load(file){
  const s=fs.lstatSync(file,{throwIfNoEntry:false});
  if(!s)return [];
  if(!s.isFile()||s.size>32768)throw Error('Invalid local decisions file');
  const rows=JSON.parse(fs.readFileSync(file,'utf8'));
  if(!Array.isArray(rows)||rows.length>32||rows.some(r=>!key.test(r.topic)||!safe(r.note)))throw Error('Invalid project decision');
  return rows;
}
function regular(root,name){
  const file=path.join(root,name),s=fs.lstatSync(file,{throwIfNoEntry:false});
  return s?.isFile()&&s.size<=4*1024*1024;
}
export function proposals(root){
  const options=[];
  const locks={'pnpm-lock.yaml':'pnpm','yarn.lock':'yarn','package-lock.json':'npm','bun.lock':'bun','bun.lockb':'bun'};
  const managers=new Set(Object.keys(locks).filter(f=>regular(root,f)).map(f=>locks[f]));
  if(regular(root,'package.json')){
    try{
      const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
      const declared=/^(npm|yarn|pnpm|bun)@/.exec(pkg.packageManager||'')?.[1];
      if(declared)managers.add(declared);
      const deps={...pkg.dependencies,...pkg.devDependencies};
      for(const [topic,pairs] of [['tests',['jest','vitest','mocha']],['payments',['stripe']],['auth',['next-auth','@clerk/nextjs']],['database',['prisma','drizzle-orm']]]){
        const match=pairs.filter(k=>typeof deps[k]==='string');
        if(match.length===1)options.push({topic,note:'Project dependency '+match[0]+'.',evidence:'package.json'});
      }
    }catch{/* Invalid metadata supplies no proposals. */}
  }
  if(managers.size===1)options.push({topic:'packages',note:'Use '+[...managers][0]+' for package management.',evidence:'package metadata'});
  return options;
}
export function decisions(root,args=[]){
  const file=store(root),[op,topic,...text]=args;
  const list=()=>{
    const proposed=proposals(root);
    const approved=load(file).map(r=>({...r,stale:!!r.evidence&&!proposed.some(p=>p.topic===r.topic&&p.note===r.note)}));
    return {approved,proposed:proposed.filter(p=>!approved.some(r=>r.topic===p.topic&&r.note===p.note))};
  };
  if(!op)return list();
  if(!['set','approve','delete'].includes(op)||!key.test(topic||'')||op!=='set'&&text.length)
    throw Error('Use decisions approve TOPIC, set TOPIC "note", or delete TOPIC');
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  const lock=file+'.lock',tmp=file+'.'+randomUUID();
  fs.writeFileSync(lock,'',{flag:'wx',mode:0o600});
  try{
    const rows=load(file).filter(r=>r.topic!==topic);
    if(op!=='delete'){
      const r=op==='set'?{topic,note:text.join(' ').trim()}:proposals(root).find(x=>x.topic===topic);
      if(!r||!safe(r.note)||rows.length>=32)throw Error('Choose a current proposal or a short plain note without secrets. Limit 32 decisions.');
      rows.push(r);
    }
    fs.writeFileSync(tmp,JSON.stringify(rows),{flag:'wx',mode:0o600});
    fs.renameSync(tmp,file);
  }finally{fs.unlinkSync(lock)}
  return list();
}
const aliases={auth:['login','signin','authentication','oauth'],packages:['install','dependencies','dependency','package'],payments:['payment','billing','stripe'],tests:['test','testing'],database:['schema','migration','migrations']};
export function applyDecision(root,task,result,limit){
  if(!limit||!intentAllowed(task)||task.length>4096||result.reviewOnly||result.ids||
    !result.ctx&&!['No verified match','No ready workflow for the named file'].includes(result.reason))return result;
  try{
    if(!fs.existsSync(store(root)))return result;
    const title=task.split(/[.!?\n]/)[0].toLowerCase();
    const words=new Set(title.match(/[a-z][a-z0-9-]*/g)||[]);
    const hits=decisions(root).approved.filter(r=>!r.stale&&[r.topic,...(aliases[r.topic]||[])].some(w=>words.has(w)));
    if(hits.length!==1)return result;
    const {topic,note}=hits[0];
    if(task.toLowerCase().includes(note.toLowerCase())||topic==='packages'&&/\b(npm|pnpm|yarn|bun)\b/i.test(task)||
       /\b(?:migrate|replace|switch|remove|override|abandon|drop|uninstall|instead|except|unrelated)\b/i.test(task))return result;
    const ctx=(result.ctx?result.ctx+'\n':'')+'Project ('+topic+'): '+note;
    const estimatedHint=Math.ceil(Buffer.byteLength(ctx)/4);
    const ceiling=Math.min(limit,65,result.ceiling??24);
    if(estimatedHint>ceiling)return result;
    return {...result,ctx,estimatedHint,ceiling,decision:topic,match:result.match||'decision',
      reason:result.ctx?result.reason+' + approved decision':'Approved project decision'};
  }catch{return result}
}
