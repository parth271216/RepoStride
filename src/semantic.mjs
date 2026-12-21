import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {available} from './engine.mjs';
import {indexProfiles,library,semanticRecords,autoMode,semanticMode,decision,budget,intentAllowed,lookup} from './library.mjs';
import {verified,download} from './download.mjs';
import {focus} from './query.mjs';
import {projectHint} from './project.mjs';
import {historyHint} from './history.mjs';

const home=process.env.REPOSTRIDE_MODEL_HOME||path.join(os.homedir(),'.repostride-models','bge-v1');
const file=path.join(home,'checked.gguf');
const runtime=path.join(home,'node_modules','node-llama-cpp','dist','index.js');
let context,llama;
function installed(){
  return path.isAbsolute(home)&&fs.existsSync(runtime)&&verified(file);
}
async function install(){
  if(!path.isAbsolute(home))throw Error('Use an absolute model directory');
  fs.mkdirSync(home,{recursive:true,mode:0o700});
  if(!fs.lstatSync(home).isDirectory())throw Error('Expected a private model directory');
  const npm=path.join(path.dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
  const command=fs.existsSync(npm)?[process.execPath,npm]:['npm'];
  const platform={win32:'win',darwin:'mac',linux:'linux'}[process.platform];
  const arch=process.arch==='arm'?'armv7l':process.arch;
  const binary=platform+'-'+arch+(platform==='mac'&&arch==='arm64'?'-metal':'');
  if(!platform)throw Error('A supported native runtime is required');
  const packages=['node-llama-cpp@3.22.4','@node-llama-cpp/'+binary+'@3.22.4'];
  const run=spawnSync(command[0],[...command.slice(1),'install','--prefix',home,'--omit=optional','--ignore-scripts',
    '--no-audit','--no-fund','--save-exact',...packages],{cwd:home,stdio:['ignore','inherit','inherit']});
  if(run.status!==0)throw Error('Local runtime install failed. Check Node and npm.');
  await download(file);
  await embed('test');
}
export async function embed(text){
  if(!context){
    if(!installed())throw Error('Run repostride setup --ai first');
    const {getLlama,LlamaLogLevel}=await import(pathToFileURL(runtime).href);
    const gpu=process.platform==='darwin'&&process.arch==='arm64'?'metal':false;
    llama=await getLlama({gpu,build:'never',logLevel:LlamaLogLevel.disabled});
    const model=await llama.loadModel({modelPath:file});
    context=await model.createEmbeddingContext({contextSize:512,threads:2});
  }
  const v=Array.from((await context.getEmbeddingFor(text.trim().slice(0,120))).vector);
  const norm=Math.hypot(...v);
  if(v.length!==384||!Number.isFinite(norm)||!norm)throw Error('Unexpected embedding');
  return v.map(n=>Number((n/norm).toFixed(6)));
}
export async function closeModel(){
  context=undefined;
  await llama?.dispose();
  llama=undefined;
}
async function similarities(root,text){
  const data=semanticRecords(root,focus(text));
  if(!data.records.length)return [];
  const query=await embed(data.query);
  const cosine=v=>v.reduce((sum,n,i)=>sum+n*query[i],0)/(Math.hypot(...v)||1);
  return data.records.map(({id,taught,learned,profile})=>{
    const manual=Math.max(-1,...taught.map(cosine));
    const repeated=learned.map(cosine).sort((a,b)=>b-a)[1]??-1;
    // A profile is weaker than two successful prompt examples.
    const similarity=profile?cosine(profile):-1;
    if(similarity>=.86&&similarity-.06>Math.max(manual,repeated))
      return {id,match:'semantic-profile',score:similarity-.06};
    return {id,match:repeated>manual?'semantic-history':'semantic',score:Math.max(manual,repeated)};
  });
}
export async function rank(root,text){
  if(!semanticMode(root))throw Error('Enable local search with repostride setup --ai');
  const scores=new Map((await similarities(root,text)).map(s=>[s.id,s]));
  return library(root,available,s=>scores.has(s.id)).filter(s=>s.state==='ready')
    .map(s=>({...s,...scores.get(s.id)})).sort((a,b)=>b.score-a.score);
}
export async function evidenceFor(root,text,manual=false){
  if(text.length>4096||(!manual&&!intentAllowed(text))||!semanticMode(root))return {};
  try{return {semantic:await similarities(root,text)}}
  catch{return {warning:'Local model unavailable. Using exact and keyword evidence.'}}
}
export async function search(root,text){
  const {semantic,warning}=await evidenceFor(root,text,true);
  if(warning)console.error(warning);
  return lookup(root,text,available,semantic);
}
export async function smartDecision(root,text){
  if(!budget(root))return decision(root,text,available);
  const {semantic,warning}=await evidenceFor(root,text);
  const result=decision(root,text,available,semantic);
  if(!result.ctx&&['No ready workflow for the named file','No verified match'].includes(result.reason)){
    try{
      const candidate=projectHint(root,text,budget(root))??historyHint(root,text,budget(root));
      if(candidate&&!library(root,available,s=>s.steps.some(step=>step.file===candidate.source)||
        (candidate.tests||[candidate.test]).some(test=>s.command.includes(test))).length)
        return candidate;
    }catch{/* A missing or unreadable index cannot authorize a suggestion. */}
  }
  return warning?{...result,warning}:result;
}
export async function semantic(root,[mode='status',...rest]){
  if(mode==='search'&&rest.length)return rank(root,rest.join(' '));
  if(rest.length)throw Error('Unexpected semantic options');
  if(mode==='index')return indexProfiles(root,embed);
  if(mode==='install'||mode==='setup'){
    if(!installed())await install();
    if(mode==='install')return {installed:true,next:'Use repostride setup --ai in your project'};
    mode='auto';
  }
  if(mode==='on'||mode==='auto')await embed('test');
  return {enabled:semanticMode(root,mode==='status'?undefined:mode),automatic:autoMode(root),installed:installed(),model:'BGE-small-en-v1.5 Q8_0'};
}
