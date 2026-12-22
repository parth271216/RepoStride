import fs from 'node:fs';
import path from 'node:path';
import {scopedTask,decision,library,graph,chain,selectProcedure,budget,offerFor,intentAllowed,compositionRows} from './library.mjs';
import {infer,fitInferred,checkList,reliable} from './skills.mjs';
import {evidenceFor,smartDecision} from './semantic.mjs';
import {signature,valid} from './procedures.mjs';
import {available} from './engine.mjs';
import {applyDecision} from './decisions.mjs';
import {testStem} from './evidence.mjs';
import {digest} from './events.mjs';
import {titleSource} from './project.mjs';

function stage(item,role){
  const steps=role==='dependency'?item.steps.map(({file})=>({action:'read',file})):item.steps;
  return {role,id:item.id,steps,check:item.command,recovery:item.recovery?.command};
}

// Keep producer checks ahead of their consumers. Dependencies provide context,
// never permission to edit an upstream module outside the requested task.
const split=task=>task.split(/\s+(?:and then|then|and)\s+(?=(?:fix|repair|implement|add|update|refactor|change|restore|debug|investigate|resolve|diagnose|improve|correct|address|troubleshoot|revise)\b)/i);
export function plan(root,task,evidence=[]){
  const parts=split(task);
  if(!intentAllowed(task))return {reason:'No clear implementation request'};
  if(parts.length===1){
    const combined=infer(root,task);
    if(combined)return combined;
  }
  if(parts.length>5)return {reason:'Split this request into at most five tasks'};
  const targets=new Set(),matches=[],gaps=[];
  for(const [index,part] of parts.entries()){
    const choice=selectProcedure(root,part,available,evidence[index]?.semantic);
    if(!choice.best){gaps.push({part:index+1,reason:choice.reason});continue}
    targets.add(choice.best.id);
    matches.push({part:index+1,...offerFor(root,task,choice.best)});
  }
  if(gaps.length)return {reason:gaps[0].reason,gaps};
  const items=compositionRows(root,available,task);
  const ordered=new Map();
  try{
    for(const id of targets){
      for(const item of chain(items,id).ordered)ordered.set(item.id,item);
    }
  }catch(error){return {reason:error.message}}
  if(ordered.size>12)return {reason:'Review the dependency graph before proceeding'};
  if(ordered.size>1&&[...ordered.values()].some(s=>!reliable(s)))
    return {reason:'Feedback or failure blocks this combination'};
  const stages=Array.from(ordered.values(),item=>stage(item,targets.has(item.id)?'target':'dependency'));
  // Include the supporting file on each edge for explicit plan inspection.
  const links=graph(items).filter(e=>ordered.has(e.from)&&ordered.has(e.to));
  const explicitOrder=parts.length>1&&/\bthen\b/i.test(task);
  // Keep the dependency graph available for inspection even on a conflict.
  if(explicitOrder&&stages.filter(s=>targets.has(s.id)).some((s,i)=>s.id!==[...targets][i]))
    return {status:'Order conflict',stages,matches,links,reviewOnly:true,reason:'Requested order conflicts with dependencies'};
  return {status:'local evidence',stages,matches,links,explicitOrder};
}

export async function smartPlan(root,task){
  const parts=split(task);
  const evidence=[];
  if(parts.length<=5)for(const part of parts)evidence.push(await evidenceFor(root,part));
  const result=plan(root,task,evidence);
  const warning=evidence.find(e=>e.warning)?.warning;
  return warning?{...result,warning}:result;
}

const units=text=>Math.ceil(Buffer.byteLength(text)/4);
export function fitPlan(result,limit){
  if(!result.stages||result.reviewOnly)return {...result,reviewOnly:true};
  if(result.inferred)return fitInferred(result,limit);
  const {matches,stages,warning}=result;
  if(stages.length===1&&matches.length===1){
    const [one]=matches;
    if(one.ctx&&units(one.ctx)>limit)return {reason:'Reminder exceeds budget',reviewOnly:true};
    return {...one,warning};
  }
  const costLimit=Math.min(65,limit,stages.reduce((n,s)=>n+Math.min(60,16+18*s.steps.length),0)-6);
  const base={ids:stages.map(s=>s.id),warning,reviewOnly:true};
  if(matches.some(m=>!m.ctx))return {...base,reason:'Details supplied or low benefit'};
  const full=brief(result);
  // The short form retains every check and target. No cutting a command in half.
  const compact=(result.explicitOrder?'Prior checks in order.':'Prior checks.')+' Verify scope.\n'+stages.map(s=>{
    const files=s.steps.filter(x=>s.role==='target'&&x.action==='write').map(x=>x.file);
    return (files.length?files.join(',')+' → ':'')+s.check;
  }).join('\n');
  // The final tier preserves every distinct check even when paths won't fit.
  const labels=stages.map(s=>s.check);
  const checks=new Set(labels).size===labels.length?'Prior checks: '+checkList(result,labels):undefined;
  const ctx=[full,compact,checks].find(s=>s&&units(s)<=costLimit);
  if(!ctx)return {...base,reason:'Complete plan exceeds reminder budget'};
  return {ids:base.ids,ctx,level:ctx===checks?'check':'route',warning,estimatedHint:units(ctx),reason:'Verified project plan'};
}
export async function assist(root,task,expand=false){
  if(scopedTask(task)!==task)return decision(root,task,available);
  const limit=budget(root);
  if(!limit)return smartDecision(root,task);
  if(!expand&&split(task).length===1){
    const combined=infer(root,task);
      if(combined){
        if(combined.reason==='Extra scope or instructions require review'&&
          !library(root).length&&titleSource(root,task))
          return smartDecision(root,task);
        return fitPlan(combined,limit);
      }
    return applyDecision(root,task,await smartDecision(root,task),limit);
  }
  return fitPlan(await smartPlan(root,task),limit);
}

const slot='{module}';
const moduleName=/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
function checkScope(scope){
  if(!moduleName.test(scope)||typeof scope!=='string')throw Error('Expected a module name, such as shipping');
}
function generalize(value,scope){
  const pattern=new RegExp('(?<![A-Za-z0-9])'+scope+'(?![A-Za-z0-9])','g');
  return value.replace(pattern,slot);
}
const checkPattern=/^(node --test|pytest|python -m pytest|python3 -m pytest) ([\w./{}-]+)$/;
function supportedFile(example){
  if(example.length>180)return false;
  return /^(?:[\w-][\w.-]*\/){0,10}[\w-][\w.-]*\.[a-zA-Z]+$/.test(example)&&
    !example.includes('..')&&!/(?:^|\/)(?:node_modules|vendor|dist|credentials?|secrets?)(?:[./_-]|$)/i.test(example);
}
function filePattern(value){
  return typeof value==='string'&&value.length<=180&&value.includes(slot)&&supportedFile(value.replaceAll(slot,'module'));
}
function validateTemplate(data){
  const match=typeof data?.check==='string'&&checkPattern.exec(data.check);
  if(data?.format!=='repostride-template-1'||!match||!filePattern(match[2])||
      !Array.isArray(data.steps)||!data.steps.length||data.steps.length>32||
      !data.steps.every(step=>['read','write'].includes(step?.action)&&filePattern(step.file))){
    throw Error('Use a supported template with a module placeholder in every path and a direct test');
  }
  return match[2];
}
export function template(root,id,scope){
  checkScope(scope);
  const item=library(root,available).find(s=>s.id===id&&s.state==='ready');
  if(!item)throw Error('Select a ready procedure');
  return fromItem(item,scope);
}
function fromItem(item,scope){
  const data={format:'repostride-template-1',
    steps:item.steps.map(s=>({action:s.action,file:generalize(s.file,scope)})),
    check:generalize(item.command,scope)};
  validateTemplate(data);
  return data;
}
// Each module counts once. No cross-project training and no execution.
export function patterns(rows){
  const groups=new Map();
  for(const row of rows){
    if(row.state!=='ready'||!reliable(row)||!row.writes.length)continue;
    const name=testStem(row.command);
    if(!moduleName.test(name)||!row.writes.some(f=>generalize(f,name).includes(slot)))continue;
    let data;
    try{data=fromItem(row,name)}catch{continue}
    const id=digest(JSON.stringify(data)).slice(0,16);
    if(!groups.has(id))groups.set(id,{id,data,examples:[]});
    const group=groups.get(id);
    if(!group.examples.some(x=>x.name===name))group.examples.push({name,id:row.id});
  }
  return [...groups.values()].filter(g=>g.examples.length>=2).sort((a,b)=>a.id.localeCompare(b.id));
}
export function previewPattern(root,id,name){
  checkScope(name);
  const match=patterns(library(root,available)).find(r=>r.id===id);
  if(!match)throw Error('Choose a current pattern ID');
  return bindTemplate(root,match.data,name);
}

function localFile(root,relative){
  const absolute=path.resolve(root,relative);
  const base=fs.realpathSync(root)+path.sep;
  const stat=fs.lstatSync(absolute,{throwIfNoEntry:false});
  return stat?.isFile()&&fs.realpathSync(absolute).startsWith(base);
}
export function adapt(root,filename,scope){
  checkScope(scope);
  const stat=fs.lstatSync(filename);
  if(!stat.isFile()||stat.size>32768)throw Error('Expected a small JSON template');
  const data=JSON.parse(fs.readFileSync(filename,'utf8'));
  return bindTemplate(root,data,scope);
}
function bindTemplate(root,data,scope){
  const test=validateTemplate(data);
  const bind=value=>value.replaceAll(slot,scope);
  const steps=data.steps.map(s=>({action:s.action,file:bind(s.file)}));
  const check=bind(data.check);
  for(const name of [...steps.map(s=>s.file),bind(test)]){
    if(!supportedFile(name)||!localFile(root,name))
      throw Error('Missing or unsupported local file: '+name);
  }
  if(!valid(check)||!signature(root,check)||!available(check.split(' ')[0]))throw Error('Local check unavailable');
  return {status:'unverified transfer',stages:[{role:'target',steps,check}]};
}
export function brief(result){
  if(!result.stages||result.reviewOnly)return '';
  const lines=result.stages.map(s=>{
    const files=new Map();
    for(const {action,file} of s.steps){
      if(action==='write'&&s.role==='target')files.set(file,'edit ');
      else if(!files.has(file))files.set(file,'read ');
    }
    return [...Array.from(files,([file,action])=>action+file),s.check].join(' → ');
  });
  return (result.status==='unverified transfer'?'Unverified template. Check locally.':'Prior steps. Verify scope.')+'\n'+lines.join('\n');
}
