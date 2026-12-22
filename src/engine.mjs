import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {categories,tools,modules,digest,parseLog,hookEvent} from './events.mjs';
import {reuse} from './reuse.mjs';
import {guide,observe} from './procedures.mjs';
import {decision,metric,request,capture,prune,config,health,budget} from './library.mjs';
import {compact,compactCommand} from './compact.mjs';
import {changes} from './changes.mjs';
import {track,handoff} from './continuity.mjs';

export function available(tool,env=process.env){
  if(!tools.includes(tool))return false;
  const endings=process.platform==='win32'?['.exe','.cmd','.bat','.com']:[''];
  for(const part of (env.PATH||env.Path||'').split(path.delimiter)){
    const dir=part.replace(/^"|"$/g,'');
    if(!path.isAbsolute(dir))continue;
    for(const ext of endings)try{
      const file=path.join(dir,tool+ext);
      if(!fs.statSync(file).isFile())continue;
      fs.accessSync(file,fs.constants.X_OK);return true;
    }catch{}
  }
  return false;
}
// Only allow substitutions with a known purpose. Never turn arbitrary output into advice.
const routes=[
  ['rg','grep','For text search, grep is available here. rg is missing.'],
  ['grep','rg','For text search, rg is available here. grep is missing.'],
  ['python','python3','The python command is missing. Check the project interpreter. python3 is available.'],
  ['python3','python','The python3 command is missing. Check the project interpreter. python is available.']
];
const inc=(map,key)=>map.set(key,(map.get(key)||0)+1);
function workflows(logs){
  const graph=new Map();
  for(const log of logs){
    const source=['Codex','Claude','mini-SWE'].includes(log.source)?log.source:'Local';
    let chain=[],last=-1;
    for(const e of log.events){
      if(e.turn<=last)chain=[];
      last=e.turn;
      const name=e.category==='tool'?e.subject:e.name;
      if(name==='other'){chain=[];continue}
      const label=name+(e.category==='success'?' ✓':' ×');
      chain.push(label);if(chain.length>3)chain.shift();
      if(e.category!=='success')continue;
      for(let n=2;n<=chain.length;n++){
        const path=chain.slice(-n);
        if(new Set(path).size===1)continue;
        const key=path.join(' → ');
        if(!graph.has(key))graph.set(key,{path,hits:0,files:new Set(),sources:new Set()});
        const p=graph.get(key);p.hits++;p.files.add(log.id);p.sources.add(source);
      }
    }
  }
  return [...graph.values()].filter(p=>p.files.size>=2).sort((a,b)=>b.files.size-a.files.size||b.hits-a.hits)
    .map(p=>({path:p.path,hits:p.hits,files:p.files.size,sources:[...p.sources].sort()}));
}
const distinct=list=>[...new Map(list.map(r=>[r.id,r])).values()];
export function analyze(records,check=available){
  const logs=distinct(records);
  let commands=0,failed=0,before=0,after=0,input=0,cached=0,output=0,usage=0,ignored=0,extra=0,repeats=0;
  const trouble=new Map(), counts=new Map(), worked=new Map();
  const edges=routes.map(([from,to,hint])=>({from,to,hint,hits:0,files:0,state:'unseen'}));
  for(const log of logs){
    input+=log.input;cached+=log.cached;output+=log.output;usage+=log.usage;ignored+=log.ignored;
    const observed=new Set(), found=new Set();
    for(let i=0;i<log.events.length;i++){
      const e=log.events[i];
      commands++;before+=e.before;after+=e.after;
      if(e.extra){extra+=e.extra;repeats++}
      if(e.category==='success'){if(e.name!=='other')inc(worked,e.name);continue}
      failed++;
      if(e.category==='other')continue;
      const key=e.category+'/'+e.subject;
      inc(counts,key); observed.add(key);
      if(e.category!=='tool')continue;
      for(const edge of edges){
        if(edge.from!==e.subject)continue;
        for(let j=i+1;j<log.events.length && j<=i+32;j++){
          const f=log.events[j];
          if(f.turn>e.turn && f.turn<=e.turn+2 && f.category==='success'&&f.name===edge.to){
            edge.hits++; found.add(edge);break;
          }
        }
      }
    }
    for(const key of observed)inc(trouble,key);
    for(const edge of found)edge.files++;
  }
  const findings=[...counts].map(([key,count])=>{
    const [type,name]=key.split('/');
    const label=type==='script'?'Missing test script':(type==='tool'?'Missing command':'Missing Python module')+
      (name==='other'?' (name withheld)':' · '+name);
    return {type,name,label,count,files:trouble.get(key)};
  }).sort((a,b)=>b.count-a.count);
  const paths=edges.filter(e=>e.hits);
  for(const edge of paths){
    edge.state=check===null?'unchecked':check(edge.from)?'restored':!check(edge.to)?'unavailable':edge.files<2?'candidate':'ready';
  }
  const recommendations=[];
  if(repeats)recommendations.push('Try --session on repeated reads within one uninterrupted task. Check that earlier text is still visible.');
  if(before>after)recommendations.push('Use repostride compact for repetitive test logs. Keep the original for debugging.');
  if(findings.some(f=>f.type==='module'&&f.files>=2&&f.name!=='other'))recommendations.push('Check which Python environment the agent starts in before changing dependencies.');
  if(paths.some(p=>p.state==='ready'))recommendations.push('Run repostride hint to see a fallback verified against your PATH.');
  if(!recommendations.length)recommendations.push('No recurring optimization to suggest yet.');
  return {logs:logs.length,duplicates:records.length-logs.length,commands,failed,before,after,extra,repeats,input,cached,output,
    workflows:workflows(logs),recommendations,usage,ignored,findings,paths,successes:Object.fromEntries(worked),hints:paths.filter(p=>p.state==='ready').map(p=>p.hint)};
}
export const maxSize=32*1024*1024;
function regular(file){
  const st=fs.lstatSync(file);
  if(!st.isFile()||st.size>maxSize)throw Error('Expected a regular file of at most 32 MiB.');
  return fs.readFileSync(file,'utf8');
}
export function load(source){
  if(source==='-'){
    const raw=fs.readFileSync(0,'utf8');
    if(Buffer.byteLength(raw)>maxSize)throw Error('Input exceeds 32 MiB.');
    return [parseLog(raw)];
  }
  const st=fs.lstatSync(source);
  if(!st.isDirectory())return [parseLog(regular(source))];
  const files=fs.readdirSync(source,{withFileTypes:true}).filter(f=>f.isFile()&&/\.jsonl?$/i.test(f.name)).sort((a,b)=>a.name.localeCompare(b.name));
  if(!files.length||files.length>1000)throw Error('Select a folder containing 1–1000 JSON or JSONL logs.');
  return files.map((f,i)=>{
    try{return parseLog(regular(path.join(source,f.name)))}
    catch(err){throw Error('Could not read log '+(i+1)+' of '+files.length+'. '+err.message)}
  });
}
const db=cwd=>path.join(cwd,'.repostride');
function ensure(cwd,create=false){
  const root=db(cwd);
  if(create&&!fs.existsSync(root))fs.mkdirSync(root,{mode:0o700});
  if(!fs.existsSync(root)||!fs.lstatSync(root).isDirectory())throw Error('Run repostride init in this workspace first.');
  const marker=path.join(root,'.gitignore');
  if(create&&!fs.existsSync(marker))fs.writeFileSync(marker,'*\n',{flag:'wx',mode:0o600});
  if(regular(marker).trim()!=='*')throw Error('Expected a RepoStride workspace with a private .repostride directory.');
  return root;
}
export const init=cwd=>ensure(cwd,true);
export function readOnce(cwd,file,session){
  if(!session)return regular(file);
  const root=init(cwd),s=fs.lstatSync(file,{bigint:true});
  if(!s.isFile()||s.size>BigInt(maxSize))throw Error('Expected a regular file up to 32 MiB.');
  const key=digest(JSON.stringify([session,path.resolve(file)]));
  const cache=path.join(root,key+'.read');
  const fingerprint=digest([s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs].join(':'));
  if(fs.existsSync(cache)){
    const [prior,stamp]=regular(cache).split(' ');
    const age=Date.now()-Number(stamp);
    if(prior===fingerprint&&age>=0&&age<300000)return '[RepoStride: metadata unchanged. Use repostride read without --session for full text.]\n';
  }
  const content=regular(file);
  const temp=cache+'.'+process.pid;
  fs.writeFileSync(temp,fingerprint+' '+Date.now(),{flag:'wx',mode:0o600});
  fs.renameSync(temp,cache);
  return content;
}
export function sessionOutput(cwd,session,raw,folded,code,command,dense=false){
  const root=ensure(cwd), key=digest('run:'+session);
  const file=path.join(root,key+'.window');
  const lock=file+'.lock';
  try{fs.writeFileSync(lock,'',{flag:'wx',mode:0o600})}catch{return folded}
  try{
    let history=[];
    if(fs.existsSync(file)){
      const window=JSON.parse(regular(file));
      if(window.version===2&&Array.isArray(window.hashes)&&window.hashes.length<=12&&
        window.hashes.every(v=>v===null||(Array.isArray(v?.lines)&&v.lines.length<=1600&&
        [v.key,...v.lines].every(h=>h===null||typeof h==='string'&&/^[a-f0-9]{64}$/.test(h))))&&Date.now()-window.time<1800000)
        history=window.hashes;
    }
    const result=reuse(history,folded,code===0,raw,dense);
    const temp=file+'.'+process.pid;
    fs.writeFileSync(temp,JSON.stringify({version:2,time:Date.now(),hashes:history}),{flag:'wx',mode:0o600});
    fs.renameSync(temp,file);
    const log=parseLog(JSON.stringify({type:'repostride.command',command,exitCode:code,output:raw}));
    const e=log.events[0];
    e.procedure=observe(cwd,command,raw,code===0);
    e.turn=Date.now();e.extra=result.hit?e.after-Buffer.byteLength(result.text):0;
    const row={session_id:'run:'+session,turn_id:'manual',tool_name:'Bash',tool_input:{command}};
    if(e.procedure)e.procedure.request=request(cwd,row);
    remember(cwd,[{id:digest(key+':'+process.pid+':'+e.turn),session:key,events:[e]}]);
    try{capture(cwd,row,e.procedure,code===0)}catch{}
    return result.text;
  }finally{fs.unlinkSync(lock)}
}
export function remember(cwd,logs){
  const root=ensure(cwd);let added=0;
  for(const log of logs){
    if(!/^[a-f0-9]{64}$/.test(log.id))throw Error('Bad record key.');
    const file=path.join(root,log.id+'.json');
    try{fs.writeFileSync(file,JSON.stringify(log),{flag:'wx',mode:0o600});added++}
    catch(err){if(err.code!=='EEXIST')throw err}
  }
  return added;
}
const safeInt=n=>Number.isSafeInteger(n)&&n>=0?n:0;
// Revalidate persisted data. No command, hint or HTML can be supplied by a memory file.
function clean(e){
  if(!categories.includes(e?.category)||!Number.isInteger(e.turn))throw Error('Bad memory. Reimport logs in a clean workspace.');
  const set=e.category==='module'?modules:tools;
  return {procedure:e.procedure,name:tools.includes(e.name)?e.name:'other',category:e.category,turn:safeInt(e.turn),
    subject:set.includes(e.subject)?e.subject:'other',before:safeInt(e.before),after:Math.min(safeInt(e.after),safeInt(e.before)),
    extra:Math.min(safeInt(e.extra),safeInt(e.after),safeInt(e.before))};
}
export function recall(cwd){
  const root=ensure(cwd);
  const names=fs.readdirSync(root).filter(n=>/^[a-f0-9]{64}\.json$/.test(n));
  const grouped=new Map(), records=[];
  for(const name of names){
    const log=JSON.parse(regular(path.join(root,name)));
    const events=log.events.map(clean);
    if(/^[a-f0-9]{64}$/.test(log.session)){
      if(!grouped.has(log.session))grouped.set(log.session,[]);
      grouped.get(log.session).push(...events);
    }else records.push({id:name.slice(0,64),source:log.source,events,...Object.fromEntries(['input','output','usage','cached','ignored'].map(k=>[k,safeInt(log[k])]))});
  }
  for(const [id,events] of grouped){
    events.sort((a,b)=>a.turn-b.turn);
    events.forEach((e,i)=>e.turn=i+1);
    records.push({id,events,input:0,cached:0,output:0,usage:0,ignored:0});
  }
  return records;
}
export function hookWorkspace(row,cwd){
  if(!row)return false;
  if(row.cwd==null)return true;
  if(typeof row.cwd!=='string'||!path.isAbsolute(row.cwd))return false;
  try{return fs.realpathSync(row.cwd)===fs.realpathSync(cwd)}catch{return false}
}
export function hook(row,cwd,client='manual',evaluated){
  if(!hookWorkspace(row,cwd)||!fs.existsSync(db(cwd)))return {};
  ensure(cwd);
  try{health(cwd,client,row)}catch{}
  if(row.hook_event_name==='PreCompact'&&row.session_id){
    request(cwd,{...row,turn_id:null},true);return {};
  }
  if(row?.hook_event_name==='UserPromptSubmit'&&typeof row.prompt==='string'){
    if(!row.session_id)return {};
    request(cwd,row,true);
    let match=evaluated??decision(cwd,row.prompt,available);
    if(row.prompt.trim()==='Continue RepoStride handoff'){
      try{match={ctx:handoff(cwd)}}catch{return {}}
    }
    if(match.reviewOnly)return {};
    const ctx=match.ctx||guide(cwd,()=>recall(cwd),row.prompt,available,true);
    if(!ctx||Math.ceil(Buffer.byteLength(ctx)/4)>budget(cwd))return {};
    const root=ensure(cwd);
    const marker=path.join(root,digest(String(row.session_id)+'|'+ctx)+'.shown');
    try{fs.writeFileSync(marker,'1',{flag:'wx',mode:0o600})}catch{return {}}
    metric(cwd,row,'hint',0,Buffer.byteLength(ctx));
    try{health(cwd,client,{hook_event_name:'HintReturned'})}catch{}
    return {hookSpecificOutput:{hookEventName:'UserPromptSubmit',additionalContext:ctx}};
  }
  if(row?.hook_event_name==='SessionStart'){
    if(row.session_id)request(cwd,row,true);
    if(fs.existsSync(path.join(db(cwd),'auto-clean')))prune(cwd,true);
    // Wait for a concrete task before putting anything in context.
    return {};
  }
  if(!['PostToolUse','PostToolUseFailure'].includes(row?.hook_event_name)||!row.session_id)return {};
  if(['Read','Write','Edit','MultiEdit','apply_patch'].includes(row.tool_name)){
    const r=row.tool_response;
    const success=row.hook_event_name==='PostToolUse'&&r!=null&&!row.error&&!r?.is_error&&
      (r.exit_code??0)===0&&!(typeof r==='string'&&/^(?:error|failed|patch rejected)/i.test(r.trim()));
    capture(cwd,row,null,success);
    if(success&&row.tool_name!=='Read')try{
      const input=row.tool_input||{};
      const files=row.tool_name==='apply_patch'?[...String(input.command||input.patch||'').matchAll(/^\*\*\* (?:Add|Update) File: ([^\r\n]+)$/gm)].map(m=>m[1]):[input.file_path];
      track(cwd,row.session_id,client,{files,ok:true,id:row.tool_use_id});
    }catch{}
    return {};
  }
  if(!['Bash','PowerShell'].includes(row.tool_name))return {};
  const event=hookEvent(row);
  if(event){
    const r=row.tool_response;
    event.procedure=observe(cwd,row.tool_input?.command,typeof r==='string'?r:r?.stdout??r?.output??r?.aggregated_output,event.category==='success');
    if(event.procedure)event.procedure.request=request(cwd,row);
    const session=digest(String(row.session_id));
    event.turn=Date.now();
    const id=digest(session+':'+(row.tool_use_id||randomUUID()));
    if(!remember(cwd,[{id,session,events:[event]}]))return {};
    capture(cwd,row,event.procedure,event.category==='success');
    try{
      const warning=track(cwd,row.session_id,client,{command:row.tool_input?.command,
        ok:event.category==='success',check:event.procedure,id:row.tool_use_id});
      if(warning&&['claude','codex'].includes(client))
        return {hookSpecificOutput:{hookEventName:row.hook_event_name,additionalContext:warning}};
    }catch{}
    if(client==='claude'&&row.tool_name==='Bash'&&event.category==='success'&&r?.interrupted===false&&
       typeof r.stdout==='string'&&r.stdout.length>500&&!r.stderr&&!r.isImage&&config(cwd)){
      const command=String(row.tool_input?.command||'');
      let text=r.stdout;
      const req=request(cwd,row);
      if(/^(?:git ls-files|rg|find|grep|(?:npm|pnpm|yarn|bun) (?:run build|install|ci))(?: [\w./-]+)*$/.test(command))
        text=compactCommand(text,command);
      if(event.procedure?.pass&&/^(?:node --test|pytest |python3? -m pytest |(?:npm|yarn|bun|pnpm) run test)/.test(event.procedure.command)){
        text=compact(text).text;
        if(req&&!/\b(?:warnings?|errors?|traceback|exception)\b/i.test(r.stdout)){
          // A successful repeated check within the same request can refer to
          // its previous output. Alternate full responses to permit refresh.
          const mark=path.join(db(cwd),digest('passed/'+req+'/'+command+'/'+digest(r.stdout))+'.repeat');
          try{fs.writeFileSync(mark,'1',{flag:'wx',mode:0o600})}
          catch(e){
            if(e.code==='EEXIST'&&fs.lstatSync(mark).isFile()){
              if(Date.now()-fs.statSync(mark).mtimeMs<300000)
                text='[RepoStride: test passed. Identical stdout earlier in this request. Run the check again to refresh.]';
              fs.unlinkSync(mark);
            }
          }
        }
      }
      const m=/^cat ([\w][\w./-]*\.(?:[cm]?[jt]sx?|py|rs|go|java|md|css))$/.exec(command);
      if(m&&req&&!m[1].includes('..')&&fs.realpathSync(path.join(cwd,m[1])).startsWith(fs.realpathSync(cwd)+path.sep)){
        const result=changes(cwd,m[1],'hook-'+req,false,Date.now(),text);
        if(result.startsWith('[Changes from full ')||result.startsWith('[Matches full ')){
          text=result.replace('Add --full before --session to refresh.','Use the Read tool for the full file.');
        }
      }
      if(Buffer.byteLength(text)+80<Buffer.byteLength(r.stdout)){
        metric(cwd,row,'rewrite',Buffer.byteLength(r.stdout),Buffer.byteLength(text));
        try{health(cwd,client,{hook_event_name:'OutputReturned'})}catch{}
        return {hookSpecificOutput:{hookEventName:'PostToolUse',updatedToolOutput:{...r,stdout:text}}};
      }
    }
  }
  return {};
}
