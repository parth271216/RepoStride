import {importsFor} from './imports.mjs';
import {sourceTerms,supportingTest} from './evidence.mjs';
import {declarations,symbolKey,location,ignored} from './location.mjs';
import {conceptsFor,docSummary,symbolOf} from './query.mjs';
// Build an advisory map from local files. Never load modules or run tests.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {digest} from './events.mjs';
import {init} from './engine.mjs';
import {normalize,valid} from './procedures.mjs';

const skip=new Set(['dist','build','node_modules','coverage','vendor','venv','__pycache__','fixtures','generated','target','out','env']);
const code=/\.(?:[cm]?[jt]sx?|py)$/i;
const testFile=f=>/(^|\/)(?:tests?|testing|__tests__)\/|(?:\.|-)(?:test|spec)\.|(?:^|\/)test_|_test\.py$/i.test(f);
const allowed=f=>typeof f==='string'&&f.length<=180&&code.test(f)&&
  /^(?:[\w-][\w.-]*\/){0,10}[\w-][\w.-]*$/.test(f)&&!f.includes('..')&&
  !/(?:^|\/)(?:secrets?|credentials?|passwords?|private|tokens?|config\.local)(?:[./_-]|$)/i.test(f);
const key=name=>name.toLowerCase().replace(/^test[_.-]|[_.-](?:test|spec)$/g,'').replace(/[._-]/g,'');
export function safeFile(root,name,canonicalRoot){
  if(!allowed(name))return;
  const f=path.resolve(root,name);
  try{
    if(fs.realpathSync.native(f)!==path.join(canonicalRoot??fs.realpathSync.native(root),name))return;
    const st=fs.lstatSync(f);
    if(!st.isFile()||st.size>1048576||st.nlink!==1)return;
    return {file:f,size:st.size};
  }catch{}
}
function catalog(root){
  const files=new Set(),dirs=[''];
  let seen=0,truncated=false;
  while(dirs.length&&!truncated){
    const dir=dirs.pop();
    let entries;
    try{entries=fs.readdirSync(path.join(root,dir),{withFileTypes:true})}catch{continue}
    for(const e of entries){
      if(++seen>20000||files.size>=3000){truncated=true;break}
      if(e.name.startsWith('.')||skip.has(e.name)||e.isSymbolicLink())continue;
      const f=dir+e.name;
      if(e.isDirectory()&&dir.split('/').length<=10)dirs.push(f+'/');
      if(e.isFile()&&allowed(f)&&!/\.(?:d\.ts|min\.js)$/.test(f))files.add(f);
    }
  }
  return {files,truncated};
}
export function noise(subject){
  return /^(?:(?:build|ci|chore|deps)\(deps(?:-dev)?\)!?:|(?:deps:\s*)?bump\b.*\b(?:from|to|group)\b|merge pull request\b|(?:release[: ]+)?v?\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?\s*$)/i.test(subject.trim());
}
export function gitChanges(root,limit=300){
  if(!fs.existsSync(path.join(root,'.git')))throw Error('Use --git in a repository root.');
  const env={...process.env,GIT_TERMINAL_PROMPT:'0',GIT_NO_LAZY_FETCH:'1',GIT_OPTIONAL_LOCKS:'0',GIT_ALLOW_PROTOCOL:''};
  for(const k of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR'])delete env[k];
  const args=['--no-pager','-c','core.fsmonitor=false','-c','log.showSignature=false','log','--first-parent',
    '--diff-merges=first-parent','--no-renames','--no-textconv','--no-ext-diff','--format=format:%x00%H %s','--name-only','-n',String(limit),'HEAD','--'];
  const r=spawnSync('git',args,{cwd:root,env,timeout:6000,maxBuffer:4194304,encoding:'utf8',windowsHide:true});
  if(r.status!==0)throw Error('Git history unavailable or too large. Retry without --git.');
  return r.stdout.split('\0').slice(1).map(block=>{
    const [header,...names]=block.trim().split(/\r?\n/);
    const subject=header.slice(header.indexOf(' ')+1);
    return {subject,names:names.filter(Boolean),skip:noise(subject)};
  });
}
function gitPairs(root,files){
  const counts=new Map();
  for(const {subject,names,skip} of gitChanges(root)){
    if(skip)continue;
    const fix=/\b(fix(?:es|ed)?|regression|bugfix|repair|resolve[sd]?)\b/i.test(subject);
    if(names.length>15)continue;
    const present=names.filter(f=>files.has(f)),src=present.filter(f=>!testFile(f)),tests=present.filter(testFile);
    if(src.length>3||tests.length>5)continue;
    for(const s of src)for(const t of tests){
      const key=s+'|'+t,prev=counts.get(key)||{total:0,fixes:0};
      prev.total++;if(fix)prev.fixes++;
      counts.set(key,prev);
    }
  }
  return counts;
}
export function discover(root,git=false,prior=[]){
  const {files,truncated}=catalog(root);
  const counts=git?gitPairs(root,files):new Map(prior.filter(r=>Number.isInteger(r.history)&&r.history>=2)
    .map(r=>[r.source+'|'+r.test,{total:r.history,fixes:r.evidence?.includes('fix history')?1:0}]));
  const refs=new Map(),hashes=new Map(),topics={};
  const canonicalRoot=fs.realpathSync.native(root);
  const symbols={};
  let symbolCount=0;
  let remaining=16*1024*1024,partial=truncated;
  for(const f of files){
    const entry=safeFile(root,f,canonicalRoot);
    if(!entry||entry.size>remaining){partial=true;continue}
    let data;
    try{data=fs.readFileSync(entry.file)}catch{partial=true;continue}
    remaining-=data.length;
    hashes.set(f,digest(data));
    const text=data.toString('utf8');
    refs.set(f,importsFor(f,text,files));
    if(!testFile(f)){
      const entries=declarations(f,text);
      symbolCount+=Object.keys(entries).length;
      if(symbolCount<=16000&&Object.keys(entries).length)symbols[f]=entries;
      const words=conceptsFor(docSummary(text));
      if(words.length>=2)topics[f]=words.slice(0,16).map(topic);
    }
  }
  const tests=[...hashes.keys()].filter(testFile),links=new Map(),byName=new Map();
  const add=(source,test,reason,history=0)=>{
    if(testFile(source)||!hashes.has(source))return;
    const id=source+'|'+test;
    if(!links.has(id)&&links.size>=6000){partial=true;return}
    if(!links.has(id))links.set(id,{source,test,evidence:[],history:0});
    const item=links.get(id);
    if(!item.evidence.includes(reason))item.evidence.push(reason);
    if(history)item.history=history;
  };
  for(const t of tests){
    const k=key(path.parse(t).name);
    if(!byName.has(k))byName.set(k,[]);
    byName.get(k).push(t);
    for(const dep of refs.get(t)){
      add(dep,t,'direct import');
      for(const child of refs.get(dep)||[])add(child,t,'indirect import');
    }
  }
  for(const s of hashes.keys()){
    if(testFile(s))continue;
    const names=byName.get(key(path.parse(s).name))||[];
    const parent=byName.get(key(path.posix.basename(path.posix.dirname(s))))||[];
    if(names.length===1)add(s,names[0],'filename');
    else if(!names.length&&parent.length===1)add(s,parent[0],'folder');
  }
  for(const [pair,{total:n,fixes}] of counts)if(n>=2){
    const [s,t]=pair.split('|');
    if(hashes.has(t)&&testFile(t)){
      add(s,t,'Git co-edit',n);
      if(fixes)add(s,t,'fix history');
    }
  }
  const score=r=>Number(r.evidence.includes('direct import'))*10+r.evidence.length+Math.min(4,r.history)/10;
  const edges=[...refs.values()].reduce((n,imports)=>n+imports.length,0);
  const direct=[...links.values()].filter(r=>r.evidence.includes('direct import'));
  const linked=new Set(direct.map(r=>r.source)).size;
  return {status:'Unverified candidates',git,partial,files:hashes.size,tests:tests.length,edges,linked,
    repeatedPairs:[...links.values()].filter(r=>r.history>=2).length,
    links:[...links.values()].sort((a,b)=>score(b)-score(a)||a.test.localeCompare(b.test)),
    hashes:Object.fromEntries(hashes),topics,symbols:symbolCount<=16000?symbols:{},symbolCount:symbolCount<=16000?symbolCount:0};
}
const topic=w=>digest('project/'+w).slice(0,16);
export function indexProject(root,git=false,prior=[]){
  const {hashes,topics,symbols,links,...summary}=discover(root,git,prior);
  const file=path.join(init(root),'project.json'),tmp=file+'.'+randomUUID();
  const candidates=links.map(r=>({...r,from:hashes[r.source],to:hashes[r.test]}));
  fs.writeFileSync(tmp,JSON.stringify({...summary,time:Date.now(),hashes,topics,symbols,candidates}),{flag:'wx',mode:0o600});
  fs.renameSync(tmp,file);
  return {...summary,links:links.length,preview:links.slice(0,5)};
}
// Show a bounded snapshot, never call Git or search chats while serving the UI.
export function previewProject(root){
  const file=path.join(root,'.repostride','project.json');
  const st=fs.lstatSync(file,{throwIfNoEntry:false});
  if(!st?.isFile()||st.size>5242880||!fs.lstatSync(path.dirname(file)).isDirectory())return;
  const {time,files,tests,partial,candidates}=JSON.parse(fs.readFileSync(file,'utf8'));
  if(!Array.isArray(candidates)||![files,tests,time].every(Number.isSafeInteger))return;
  const links=[];
  for(const r of candidates){
    if(!allowed(r?.source)||!allowed(r?.test)||!testFile(r.test)||!Array.isArray(r.evidence))continue;
    links.push({source:r.source,test:r.test,evidence:r.evidence.filter(v=>
      ['direct import','indirect import','Git co-edit','fix history','filename','folder'].includes(v)),
      history:Number.isInteger(r.history)?r.history:0});
  }
  return {files,tests,partial:!!partial,time,links};
}
export function prepare(root,options){
  const explicit=options.includes('--git');
  const automatic=!options.includes('--no-git')&&fs.existsSync(path.join(root,'.git'));
  if(!explicit&&!automatic)return indexProject(root);
  try{return indexProject(root,true)}
  catch(error){
    if(explicit||!error.message.startsWith('Git history unavailable'))throw error;
    return {...indexProject(root),warning:'Git history unavailable. Indexed current files only.'};
  }
}
// Only rebuild the local file map. A saved project file cannot opt into running Git.
function refresh(root,name,hash){
  const file=path.join(root,'.repostride','project.json');
  if(!fs.existsSync(file)||!fs.lstatSync(path.dirname(file)).isDirectory())return false;
  const st=fs.lstatSync(file);
  if(!st.isFile()||st.size>5242880)return false;
  const {time,hashes,candidates}=JSON.parse(fs.readFileSync(file,'utf8'));
  if(!Array.isArray(candidates))return false;
  const changed=hashes?.[name]!==hash || candidates.some(r=>{
    if(r.source!==name)return false;
    const t=safeFile(root,r.test);
    return !t||digest(fs.readFileSync(t.file))!==r.to;
  });
  // Periodic sweep discovers new files and changes to indirect imports.
  if(changed||!Number.isSafeInteger(time)||Date.now()-time>300000||time>Date.now())
    indexProject(root,false,candidates);
  return changed;
}
export function related(root,name,automatic=false){
  const normalized=name.replaceAll('\\','/').replace(/^\.\//,'');
  const source=safeFile(root,normalized);
  if(!source)return [];
  const hash=digest(fs.readFileSync(source.file));
  if(refresh(root,normalized,hash)&&automatic)return [];
  const results=[];
  for(const filename of ['project.json','import.json','history.json','team.json','shared.json']){
    for(const r of linksFrom(root,filename,normalized,hash)){
      const prior=results.find(p=>p.test===r.test);
      if(prior)prior.evidence.push(...r.evidence);
      else results.push(r);
    }
  }
  return results;
}
function linksFrom(root,filename,normalized,hash){
  const f=path.join(root,'.repostride',filename);
  if(!fs.existsSync(f))return [];
  const stat=fs.lstatSync(f);
  if(!stat.isFile()||stat.size>5242880||!fs.lstatSync(path.dirname(f)).isDirectory())return [];
  const {time,candidates,partial,project}=JSON.parse(fs.readFileSync(f,'utf8'));
  if(filename==='history.json'&&project&&project!==digest(fs.realpathSync.native(root)))return [];
  if(!Array.isArray(candidates)||!Number.isSafeInteger(time)||time>Date.now()||Date.now()-time>7*86400000)return [];
  const results=[];
  for(const row of candidates.filter(c=>c?.source===normalized&&c.from===hash).slice(0,64)){
    const test=safeFile(root,row.test);
    if(!test||!testFile(row.test)||!Array.isArray(row.evidence))continue;
    const bytes=fs.readFileSync(test.file);
    if(digest(bytes)!==row.to)continue;
    const direct=filename==='project.json'&&!partial&&importsFor(row.test,bytes.toString('utf8'),new Set([normalized])).includes(normalized);
    results.push({source:normalized,test:row.test,evidence:row.evidence,history:row.history,direct,verified:false});
  }
  return results;
}
// One explicitly selected log. Retain paths and fingerprints only. Imported
// evidence never contributes sessions to the verified workflow library.
export function importSession(root,filename,save=false){
  const st=fs.lstatSync(filename);
  if(!st.isFile()||st.size>32*1024*1024)throw Error('Choose a regular Codex JSONL file up to 32 MiB.');
  const items=new Map();
  let active=false,file;
  for(const line of fs.readFileSync(filename,'utf8').split(/\r?\n/)){
    if(!line.trim())continue;
    let e;
    try{e=JSON.parse(line)}catch{throw Error('Invalid Codex JSONL')}
    if(e?.type==='turn.started'){file=undefined;active=true}
    if(['turn.completed','turn.failed','thread.started'].includes(e?.type))active=false;
    if(!active||e?.type!=='item.completed')continue;
    const i=e.item;
    if(i?.type==='file_change'){
      file=undefined;
      if(i.status!=='completed'||i.changes?.length!==1)continue;
      const change=i.changes[0];
      if(typeof change?.path!=='string'||!['add','update'].includes(change.kind))continue;
      const relative=path.relative(root,path.resolve(root,change.path)).split(path.sep).join('/');
      if(allowed(relative)&&!testFile(relative))file=relative;
    }
    if(!file||i?.type!=='command_execution')continue;
    if(i.exit_code!==0){file=undefined;continue}
    const cmd=normalize(i.command,root);
    const test=cmd.split(' ').at(-1);
    if(!valid(cmd)||!allowed(test)||!testFile(test))continue;
    const a=safeFile(root,file),b=safeFile(root,test);
    if(!a||!b)continue;
    items.set(file+'|'+test,{source:file,test,evidence:['imported log'],history:0,
      from:digest(fs.readFileSync(a.file)),to:digest(fs.readFileSync(b.file))});
    if(items.size>=200)break;
  }
  const candidates=[...items.values()];
  if(save&&candidates.length){
    const dest=path.join(init(root),'import.json'),tmp=dest+'.'+randomUUID();
    fs.writeFileSync(tmp,JSON.stringify({time:Date.now(),candidates}),{flag:'wx',mode:0o600});
    fs.renameSync(tmp,dest);
  }
  return {saved:save&&candidates.length>0,verified:false,links:candidates.map(({source,test})=>({source,test}))};
}
// Resolve a task against the indexed catalog. When several files have the
// same name, only a unique matching test may be suggested, never an edit.
// A literal module name can stand in for its path only in a complete,
// recent inventory. Ambiguous names and common verbs stay silent.
export function uniqueModule(root,name){
  if(!/^[a-zA-Z][\w-]{3,79}$/.test(name)||
    /^(?:index|main|app|core|utils?|common|base|config|service|default|shared|head|last|divide|checkout|test|tests|helper|types?)$/i.test(name))return;
  const f=path.join(root,'.repostride','project.json'),st=fs.lstatSync(f,{throwIfNoEntry:false});
  if(!st?.isFile()||st.size>5242880||!fs.lstatSync(path.dirname(f)).isDirectory())return;
  const {time,hashes,partial}=JSON.parse(fs.readFileSync(f,'utf8'));
  if(partial||!Number.isSafeInteger(time)||time>Date.now()||Date.now()-time>300000)return;
  const matches=Object.keys(hashes||{}).filter(f=>allowed(f)&&!testFile(f)&&path.parse(f).name.toLowerCase()===name.toLowerCase());
  if(matches.length===1)return matches[0];
}
function inferSource(root,prompt){
  if(prompt.length>1024||/[/\\]|[a-zA-Z]\.[a-zA-Z]/.test(prompt))return;
  const f=path.join(root,'.repostride','project.json');
  if(!fs.lstatSync(path.dirname(f)).isDirectory())return;
  const st=fs.lstatSync(f);
  if(!st.isFile()||st.size>5242880)return;
  const {time,hashes,topics,symbols,partial,candidates}=JSON.parse(fs.readFileSync(f,'utf8'));
  if(!Number.isSafeInteger(time)||time>Date.now()||!hashes||!Array.isArray(candidates))return;
  if(Date.now()-time>300000){
    indexProject(root,false,candidates);
    return;
  }
  if(partial)return;
  const symbol=symbolOf(prompt);
  if(symbol&&(/[_A-Z]|\$/.test(symbol)||prompt.includes(symbol+'()')||prompt.includes('\x60'+symbol+'\x60'))){
    const k=symbolKey(symbol);
    const found=Object.keys(symbols||{}).filter(f=>Object.hasOwn(symbols[f],k));
    if(found.length>1)return;
    if(found.length){
      const name=found[0],entry=safeFile(root,name);
      if(!entry)return;
      const bytes=fs.readFileSync(entry.file);
      if(digest(bytes)!==hashes[name]){indexProject(root,false,candidates);return}
      if(declarations(name,bytes.toString('utf8'))[k])return name;
      return;
    }
  }
  const sentence=prompt.split(/[.!?]\s|\n/)[0];
  const query=conceptsFor(sentence).filter(w=>!['bug','broken','fails','code','add','improve','diagnose'].includes(w));
  if(!symbol&&(!query.length||query.length>8))return;
  const keys=query.map(topic);
  const tested=new Set(candidates.filter(r=>r.evidence?.includes('direct import')&&
    key(path.parse(r.source).name)===key(path.parse(r.test).name)).map(r=>r.source));
  const hits=[];
  for(const name of Object.keys(hashes)){
    if(!tested.has(name)||!allowed(name)||testFile(name))continue;
    const stem=path.parse(name).name;
    if(/^(?:index|utils?|helpers?|common|main|app|base|shared|default|config|types?)$/i.test(stem))continue;
    const words=conceptsFor(stem);
    const exact=symbol===stem;
    const docs=topics?.[name];
    const full=keys.length>=3&&Array.isArray(docs)&&keys.length>=docs.length*.6&&keys.every(k=>docs.includes(k));
    if(!exact&&!full&&(!words.length||!words.every(w=>query.includes(w))))continue;
    const remaining=query.filter(w=>!words.includes(w));
    if(remaining.length){
      const entry=safeFile(root,name);
      if(!entry)return;
      const bytes=fs.readFileSync(entry.file);
      if(digest(bytes)!==hashes[name]){indexProject(root,false,candidates);return}
      const current=conceptsFor(docSummary(bytes.toString('utf8')));
      if(!(full?query:remaining).every(w=>current.includes(w)))continue;
    }
    if(!exact&&query.length===1&&!/^(?:login|logout|payment|invoice|refund|email|search|password)$/.test(query[0]))continue;
    hits.push(name);
    if(hits.length>1)return;
  }
  return hits[0];
}
// A shared implementation needs a unique test topic and independent source evidence.
function sharedTarget(root,prompt){
  if(prompt.length>1024||/[/\\]|[a-zA-Z]\.[a-zA-Z]/.test(prompt))return;
  const f=path.join(root,'.repostride','project.json');
  if(!fs.lstatSync(path.dirname(f)).isDirectory())return;
  const st=fs.lstatSync(f);
  if(!st.isFile()||st.size>5242880)return;
  const {partial,candidates,time}=JSON.parse(fs.readFileSync(f,'utf8'));
  if(partial||!Array.isArray(candidates)||!(Date.now()-time>=0&&Date.now()-time<=300000))return;
  const text=prompt.split(/[.!?]\s|\n/)[0];
  const words=conceptsFor(text);
  const direct=candidates.filter(r=>r.evidence?.includes('direct import'));
  const counts=new Map();
  for(const r of direct)counts.set(r.source,(counts.get(r.source)||0)+1);
  const matches=direct.filter(r=>{
    if(counts.get(r.source)<2||!allowed(r.test)||!allowed(r.source))return false;
    const terms=conceptsFor(path.parse(r.test).name.replace(/^test_|[.-](test|spec)$/gi,''));
    return terms.length&&terms.every(w=>words.includes(w));
  });
  if(matches.length!==1)return;
  const {source,test}=matches[0],entry=safeFile(root,source);
  if(!entry)return;
  const terms=sourceTerms(fs.readFileSync(entry.file,'utf8'));
  if(supportingTest(text,'node --test '+test,[source],terms))return {source,test};
}
// Match a distinctive module name in the task title. An index file
// gets its name from its parent directory. Never rank raw commit prose.
const moduleLabel=f=>/^index$/i.test(path.parse(f).name)?path.basename(path.dirname(f)):path.parse(f).name;
export function titleSource(root,prompt){
  const title=prompt.split(/[.!?](?:\s|$)|\n/)[0];
  if(prompt.length>1024||/[\/\\]|\w\.\w|\b(?:or|except|instead|only|git|branch|checkout|versus|exclude|leave|unless|then)\b/i.test(title)||
    /\b(?:fix|update|repair|edit|change|modify|refactor|delete|remove|implement)\b/i.test(stripDetails(prompt.slice(title.length)))||
    /\b(?:then|and)\s+(?:fix|update|repair|change|edit|implement)\b/i.test(title))return;
  const f=path.join(root,'.repostride','project.json');
  const st=fs.lstatSync(f,{throwIfNoEntry:false});
  if(!st?.isFile()||st.size>5242880||!fs.lstatSync(path.dirname(f)).isDirectory())return;
  const {hashes,partial,time}=JSON.parse(fs.readFileSync(f,'utf8'));
  if(partial||!(Date.now()-time>=0&&Date.now()-time<=300000))return;
  const words=conceptsFor(title),hits=[];
  const first=title.replace(/^(?:please\s+)?(?:fix|repair|debug|update|refactor|investigate|resolve|correct|implement)\s+(?:the\s+)?/i,'').split(/\s/)[0];
  for(const file of Object.keys(hashes)){
    if(!allowed(file)||testFile(file))continue;
    const label=moduleLabel(file);
    if(label.length<4||/^(?:core|types?|utils?|main|index|base|config|common|helpers?|default|head|last|divide|checkout|format|data|shared|service|object|tests?|model|version|values?|error|options?)$/i.test(label))continue;
    const terms=conceptsFor(label);
    if(!/^index$/i.test(path.parse(file).name)&&words.some(w=>!terms.includes(w)&&!['bug','module','plugin'].includes(w)))continue;
    const literal=first.toLowerCase()===label.toLowerCase();
    if(literal&&new RegExp('\\b'+label+'\\s+(?:and|plus|with)\\b','i').test(title))return;
    if(literal&&/\b(?:and|plus)\b/i.test(title)){
      const tail=title.split(/\b(?:and|plus)\b/i).at(-1).toLowerCase().split(/\W+/);
      if(Object.keys(hashes).some(other=>other!==file&&!testFile(other)&&tail.includes(moduleLabel(other).toLowerCase())))return;
    }
    if(!literal&&title.toLowerCase().split(/[^a-z0-9_-]+/).includes(label.toLowerCase()))return;
    if(!literal&&!(terms.length&&terms.every(w=>words.includes(w))&&
      (terms.length>1||/^(?:login|logout|payment|refund|email|password|invoice)$/.test(terms[0]))))continue;
    hits.push(file);
    if(hits.length>1)return;
  }
  if(hits.length===1){
    const file=hits[0],entry=safeFile(root,file);
    if(entry&&digest(fs.readFileSync(entry.file))===hashes[file])return file;
  }
}
const stripDetails=s=>s.replace(/\bedit only (?:the )?(?:implementation|source) files\b/gi,'')
  .replace(/\bcheck the fix\b/gi,'');
export function projectHint(root,prompt,limit){
  if(!limit||!fs.existsSync(path.join(root,'.repostride','project.json')))return;
  const names=(prompt.replaceAll('\\','/').match(/[\w./-]+/g)||[]).map(s=>s.replace(/[.]+$/,'').replace(/^\.\//,'')).filter(allowed);
  if(names.length>1||names.some(testFile))return;
  const inferred=names[0]||inferSource(root,prompt)||titleSource(root,prompt);
  const shared=inferred?null:sharedTarget(root,prompt);
  const source=inferred||shared?.source;
  if(!source)return;
  const direct=related(root,source,true).filter(r=>r.direct&&(!shared||r.test===shared.test));
  const matching=direct.filter(r=>key(moduleLabel(source))===key(path.parse(r.test).name));
  const repeated=direct.filter(r=>r.history>=2);
  const hits=shared?direct:matching.length?matching:repeated;
  if(hits.length!==1)return;
  const [r]=hits;
  if(prompt.includes(r.test))return;
  const entry=safeFile(root,source);
  if(!entry)return;
  const bytes=fs.readFileSync(entry.file);
  const feedbackKey=digest(source+'|'+r.test+'|'+digest(bytes)+'|'+digest(fs.readFileSync(safeFile(root,r.test).file)));
  if(!names.length&&ignored(root,feedbackKey))return;
  const target=location(source,bytes.toString('utf8'),prompt);
  let ctx=names.length?'Unverified test importing this file: '+r.test:
    'Inspect first (unverified): '+target+' + '+r.test;
  if(!names.length&&Buffer.byteLength(ctx)>96)ctx='Unverified: '+source+' + '+r.test;
  const cost=Math.ceil(Buffer.byteLength(ctx)/4);
  if(cost<=Math.min(24,limit))return {ctx,source:r.source,test:r.test,feedbackKey,match:'project',estimatedHint:cost,
    evidence:r.evidence,coEdits:r.history,reason:shared?'Shared source, corroborated test and current import':matching.length?'Current import and matching module name':'Current import and repeated Git co-edits'};
}
