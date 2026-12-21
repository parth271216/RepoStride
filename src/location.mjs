import path from 'node:path';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {digest,shellCommand} from './events.mjs';
import {symbolOf} from './query.mjs';

// Small lexical index. Only top-level declarations, never execute project code.
export const symbolKey=name=>digest('symbol/'+name).slice(0,20);
export function declarations(file,text){
  const py=file.endsWith('.py');
  const pattern=py?/^(?:async\s+)?def\s+([A-Za-z_]\w{0,79})\s*\(/:
    /^(?:export\s+(?:default\s+)?)?(?:(?:async\s+)?function\s+([A-Za-z_$][\w$]{0,79})\s*[(<]|(?:const|let|var)\s+([A-Za-z_$][\w$]{0,79})\s*=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|\w+\s*=>))/;
  const result={};
  let block;
  for(const [i,line] of text.split('\n').entries()){
    if(block){if(line.includes(block))block=null;continue}
    const start=py?line.match(/^\s*("""|''')/)?.[1]:line.includes('/*')?'/*':line.includes('\x60')?'\x60':null;
    if(start){
      const end=start==='/*'?'*/':start;
      if(!line.includes(end,line.indexOf(start)+start.length))block=end;
      continue;
    }
    const m=pattern.exec(line);
    if(!m)continue;
    const key=symbolKey(m[1]||m[2]);
    if(!Object.hasOwn(result,key)&&Object.keys(result).length>=64)return {};
    result[key]=Object.hasOwn(result,key)?0:i+1;
  }
  return result;
}
export function location(file,text,prompt){
  const index=declarations(file,text);
  const name=symbolOf(prompt)||path.parse(file).name;
  const line=index[symbolKey(name)];
  return line?file+':'+line:file;
}

// Observe paths and checks without recording the raw command, task or output.
export function tracker(root,source,test){
  const evidence={opened:false,edited:false,checked:false,broad:false};
  return {evidence,record(item){
    if(item?.type==='file_change'&&item.status==='completed'){
      if(item.changes?.some(c=>path.resolve(root,c.path)===path.resolve(root,source)))evidence.edited=true;
    }
    if(item?.type!=='command_execution'||item.exit_code!==0)return;
    const cmd=shellCommand(item.command).replaceAll('\\','/');
    const paths=cmd.split(/[\s,;|'"()]+/).map(x=>x.replace(/^\.\//,''));
    if(/\b(?:cat|Get-Content|type|head|tail|sed|more)\s/i.test(cmd)&&paths.includes(source))evidence.opened=true;
    if(/\b(?:node --test|pytest)\b/.test(cmd)&&paths.includes(test))evidence.checked=true;
    if(/\b(?:Get-ChildItem|git ls-files|ls|find|rg --files)\b/i.test(cmd))evidence.broad=true;
  }};
}
function feedback(root,key){
  const file=path.join(root,'.repostride',digest('follow/'+key)+'.follow');
  const stat=fs.lstatSync(file,{throwIfNoEntry:false});
  let history=[];
  if(stat?.isFile()&&stat.size<1024&&Date.now()-stat.mtimeMs<7*86400000){
    const data=JSON.parse(fs.readFileSync(file,'utf8'));
    if(Array.isArray(data))history=data.filter(v=>typeof v==='boolean').slice(-3);
  }
  return {file,history};
}
export function ignored(root,key){
  const {history}=feedback(root,key);
  return history.length===3&&history.every(v=>!v);
}
export function rememberUse(root,key,e){
  const {file,history}=feedback(root,key);
  const tmp=file+'.'+randomUUID();
  fs.writeFileSync(tmp,JSON.stringify([...history,Boolean(e.opened||e.edited||e.checked)].slice(-3)),{flag:'wx',mode:0o600});
  fs.renameSync(tmp,file);
}
