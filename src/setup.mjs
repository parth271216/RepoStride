import {version} from './version.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {init} from './engine.mjs';
import {digest} from './events.mjs';

const files={codex:'.codex/hooks.json',claude:'.claude/settings.local.json'};
const launch=fileURLToPath(new URL('../bin/repostride.mjs',import.meta.url));
const commands=['UserPromptSubmit','PostToolUse','PostToolUseFailure','SessionStart','PreCompact'];
const matcher=name=>name==='claude'?'^(Bash|PowerShell|Read|Edit|Write|MultiEdit)$':'^(Bash|apply_patch)$';
export function detect(name){
  return (process.env.PATH||'').split(path.delimiter).some(d=>path.isAbsolute(d)&&
    (process.platform==='win32'?['.exe','.cmd','.bat']:['']).some(ext=>fs.existsSync(path.join(d,name+ext))));
}
function read(file){
  let st;
  try{st=fs.lstatSync(file)}catch(e){if(e.code==='ENOENT')return null;throw e}
  if(!st.isFile()||st.size>2097152)throw Error('Expected a regular configuration file up to 2 MiB.');
  return fs.readFileSync(file,'utf8');
}
function parse(raw){
  const obj=raw===null?{}:JSON.parse(raw.replace(/^\uFEFF/,''));
  const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
  if(!plain(obj)||('hooks' in obj&&!plain(obj.hooks)))throw Error('Unexpected hook settings. No changes made.');
  for(const k of commands)if(obj.hooks&&k in obj.hooks&&!Array.isArray(obj.hooks[k]))throw Error('Hook groups must be arrays.');
  return obj;
}
function replace(file,previous,newText){
  if(read(file)!==previous)throw Error('Settings changed during setup. Retry after reviewing your file.');
  if(newText===null){fs.unlinkSync(file);return}
  if(previous===null){fs.writeFileSync(file,newText,{flag:'wx',mode:0o600});return}
  const tmp=file+'.repostride-'+process.pid;
  fs.writeFileSync(tmp,newText,{flag:'wx',mode:fs.statSync(file).mode&0o777});
  fs.renameSync(tmp,file);
}
function command(cwd){
  const quote=s=>{
    if(/[\r\n"'$%!\x60]/.test(s))throw Error('Choose a stable installation path without shell expansion characters.');
    return '"'+s.replaceAll('\\','/')+'"';
  };
  return quote(process.execPath)+' '+quote(path.join(cwd,'.repostride','runtime-'+version,'bin','repostride.mjs'))+' hook';
}
function installRuntime(cwd){
  const target=path.join(cwd,'.repostride','runtime-'+version);
  const source=path.dirname(path.dirname(launch));
  for(const folder of [target,path.join(target,'bin'),path.join(target,'src')]){
    if(!fs.existsSync(folder))fs.mkdirSync(folder,{mode:0o700});
    if(!fs.lstatSync(folder).isDirectory())throw Error('Unexpected runtime path.');
  }
  for(const f of ['package.json','bin/repostride.mjs',...fs.readdirSync(path.join(source,'src')).filter(f=>f.endsWith('.mjs')).map(f=>'src/'+f)]){
    const contents=read(path.join(source,f));
    const dest=path.join(target,f),old=read(dest);
    if(old!==null&&old!==contents)throw Error('Local runtime differs from installed copy. Review it before reconnecting.');
    if(old===null)replace(dest,null,contents);
  }
}
function owned(h){
  return h?.type==='command'&&typeof h.command==='string'&&/^"[^"]+node(?:\.exe)?" "[^"]+\/\.repostride\/runtime-[\d.]+(?:-beta\.\d+)?\/bin\/repostride\.mjs" hook(?: (?:claude|codex))?$/i.test(h.command);
}
// Evidence must be newer than the client's current settings. An old install
// must not make a freshly upgraded handler look active.
export function verify(cwd,activity,now=Date.now()){
  const result=[];
  for(const [client,settings] of Object.entries(files)){
    const status=configure(cwd,'status',client);
    if(!status.includes(' · configured · ')){
      result.push(status);
      if(status.includes('partial or moved'))result.push('  Reconnect with repostride init --agent '+client+' and review hook trust after restarting.');
      continue;
    }
    if(client==='claude'&&parse(read(path.join(cwd,settings))).disableAllHooks===true){
      result.push('claude · hooks disabled in '+settings+' · use repostride decide for manual hints');
      continue;
    }
    const since=Math.max(Math.floor(fs.statSync(path.join(cwd,settings)).mtimeMs),now-86400000);
    const events=activity[client]||{};
    const recent=key=>{
      const time=Date.parse(events[key]);
      return time>=since&&time<=now;
    };
    const prompt=recent('UserPromptSubmit'),tool=recent('PostToolUse');
    result.push(status);
    if(prompt)result.push(recent('HintReturned')?
      '  RepoStride returned a hint. Client display and use are not confirmed.':
      '  Prompts reached RepoStride. No hint returned since setup or in the last 24 hours. Try repostride decide "your task".');
    if(prompt&&tool){
      result.push('  Received prompt and tool events within 24 hours. Last tool event '+events.PostToolUse);
    }else{
      result.push('  Still waiting for '+(!prompt&&!tool?'prompt and tool events':prompt?'a tool event':'a prompt event')+'.');
      result.push('  Restart the client in this folder. '+(client==='codex'?
        'Review project trust and /hooks in Codex.':'Review project permissions and /hooks in Claude Code.'));
      result.push('  Manual fallback: repostride decide "your task". No automatic hint is guaranteed.');
      result.push('  Ask it to read a project file with a shell command, then run repostride verify again.');
    }
  }
  return result.join('\n');
}
export function configure(cwd,mode,choice='auto'){
  if(!['codex','claude','both','auto'].includes(choice))throw Error('Choose auto, codex, claude or both.');
  const names=Object.keys(files).filter(n=>choice==='both'||choice===n||choice==='auto'&&(mode!=='init'||detect(n)));
  if(!names.length)throw Error('No agent detected on PATH. Specify --agent codex or --agent claude.');
  const changes=[];
  const reports=[];
  for(const name of names){
    const location=files[name],file=path.join(cwd,location),folder=path.dirname(file);
    try{if(!fs.lstatSync(folder).isDirectory())throw Error('Agent settings must be in a regular directory.')}
    catch(e){if(e.code!=='ENOENT')throw e}
    const original=read(file),config=parse(original);
    const events=commands.filter(k=>k!=='PostToolUseFailure'||name==='claude');
    const cmd=command(cwd)+' '+name;
    const entries=events.map(k=>(config.hooks?.[k]||[]).flatMap(g=>Array.isArray(g?.hooks)?g.hooks.filter(owned):[]));
    const count=entries.flat().length;
    const ready=entries.every((items,i)=>{
      if(items.length!==1||items[0].command!==cmd)return false;
      const key=events[i];
      const group=config.hooks[key].find(g=>Array.isArray(g?.hooks)&&g.hooks.includes(items[0]));
      const expected=key.startsWith('Post')?matcher(name):undefined;
      return group?.matcher===expected;
    });
    if(mode==='status'){
      const runtime=path.join(cwd,'.repostride','runtime-'+version);
      reports.push(name+' · '+(ready&&['bin/repostride.mjs','package.json','src/version.mjs'].every(file=>fs.existsSync(path.join(runtime,file)))?'configured':count?'partial or moved':'off')+' · '+location);continue;
    }
    if((mode==='init'&&ready)||(mode==='disconnect'&&!count)){
      reports.push(name+' · already '+(ready?'configured':'off'));continue;
    }
    config.hooks??={};
    for(const key of events){
      const groups=(config.hooks[key]||[]).flatMap(g=>{
        if(!Array.isArray(g?.hooks)||!g.hooks.some(owned))return [g];
        const hooks=g.hooks.filter(h=>!owned(h));
        return hooks.length?[{...g,hooks}]:[];
      });
      if(mode==='init')groups.push({...key.startsWith('Post')?{matcher:matcher(name)}:{},hooks:[{type:'command',command:cmd,timeout:5}]});
      if(groups.length)config.hooks[key]=groups;
      else delete config.hooks[key];
    }
    if(!Object.keys(config.hooks).length)delete config.hooks;
    changes.push({name,file,original,updated:JSON.stringify(config,null,2)+'\n'});
    reports.push(name+' · '+(mode==='init'?'configured':'disconnected')+' · '+location);
  }
  if(mode!=='status'){
    const root=init(cwd),applied=[];
    if(mode==='init')installRuntime(cwd);
    try{
      for(const c of changes){
        if(c.original!==null){
          const file=path.join(root,c.name+'-'+digest(c.original)+'.backup');
          if(read(file)===null)fs.writeFileSync(file,c.original,{flag:'wx',mode:0o600});
        }
        fs.mkdirSync(path.dirname(c.file),{recursive:true});
        replace(c.file,c.original,c.updated);applied.push(c);
      }
    }catch(err){
      for(const c of applied.reverse())replace(c.file,c.updated,c.original);
      throw err;
    }
  }
  if(mode==='init')reports.push('Restart your agent and review hook trust. After a task, run repostride verify. Keep .repostride/ private. It contains the hook runtime and settings backups. Review local settings before committing.');
  return reports.join('\n');
}
