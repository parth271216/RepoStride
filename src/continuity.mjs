import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {digest,shellCommand} from './events.mjs';
import {init} from './engine.mjs';
import {budget,metric} from './library.mjs';
import {normalize,valid,signature} from './procedures.mjs';
import {safeFile} from './project.mjs';

const day=86400000;
function read(file){
  const st=fs.lstatSync(file,{throwIfNoEntry:false});
  if(!st?.isFile()||st.size>8192)return {};
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  return data?.time<=Date.now()&&Date.now()-data.time<day?data:{};
}
function write(file,data){
  const tmp=file+'.'+randomUUID();
  fs.writeFileSync(tmp,JSON.stringify({...data,time:Date.now()}),{flag:'wx',mode:0o600});
  fs.renameSync(tmp,file);
}
function fingerprint(root,name){
  const f=safeFile(root,name);
  return f&&digest(fs.readFileSync(f.file));
}
// Local observations only. Never persist prompt text or tool output.
export function track(root,session,client,{files=[],command,ok,id,check}){
  if(!session)return;
  const db=init(root),key=digest(client+'/'+session);
  const f=path.join(db,key+'.activity'),latest=path.join(db,'latest.activity');
  let data=read(f);
  if(id&&data.last===digest(String(id)))return;
  data.last=id?digest(String(id)):null;
  if(files.length&&ok){
    for(const file of files.slice(0,16)){
      if(typeof file!=='string')continue;
      const name=path.relative(root,path.resolve(root,file)).split(path.sep).join('/');
      const hash=fingerprint(root,name);
      if(!hash)continue;
      data.files=[...(data.files||[]).filter(x=>x.name!==name),{name,hash}].slice(-5);
    }
    delete data.loop;delete data.test;
  }else if(command){
    const cmd=normalize(shellCommand(command),root);
    if(check&&valid(check.command))data.test={command:check.command,stamp:check.stamp,pass:check.pass};
    if(ok)delete data.loop;
    else{
      const hash=digest(cmd||command);
      const n=data.loop?.hash===hash&&Date.now()-data.time<600000?data.loop.n+1:1;
      data.loop={hash,n};
    }
  }
  write(f,data);
  if(data.files?.length||data.test)write(latest,{key});
  if(data.loop?.n!==3||!command||ok)return;
  metric(root,{session_id:session},'loop',0,0);
  const warning='Same command failed 3 times. Check the cause before retrying.';
  if(Math.ceil(Buffer.byteLength(warning)/4)<=budget(root))return warning;
}
export function handoff(root,mode='show',note=''){
  const db=init(root),file=path.join(db,'handoff.json');
  if(mode==='clear'){if(fs.lstatSync(file,{throwIfNoEntry:false})?.isFile())fs.unlinkSync(file);return 'Handoff cleared.'}
  let data=read(file);
  if(mode==='save'){
    const {key}=read(path.join(db,'latest.activity'));
    if(!/^[a-f0-9]{64}$/.test(key))throw Error('No recent connected edits or checks.');
    if(note.length>100||/[\r\n\x00-\x1f]/.test(note))throw Error('Use one short next step (100 characters max).');
    const recent=read(path.join(db,key+'.activity'));
    data={files:recent.files||[],test:recent.test,note};
  }else if(mode!=='show')throw Error('Use handoff save [next step], show or clear.');
  const files=(data.files||[]).filter(x=>x.hash&&fingerprint(root,x.name)===x.hash);
  if(files.length!==(data.files||[]).length)throw Error('Files changed. Review before saving a new handoff.');
  const t=data.test;
  if(t&&(!valid(t.command)||!t.stamp||signature(root,t.command)!==t.stamp))throw Error('Check changed. Review this handoff.');
  if(!files.length&&!t)throw Error('No recent handoff. Use repostride handoff save.');
  const parts=['Review prior work.',data.note?'Next: '+data.note:'',t?(t.pass?'Passed: ':'Failed: ')+t.command:''];
  const fits=s=>Buffer.byteLength(s)<=4*budget(root);
  let text=parts.filter(Boolean).join(' ');
  for(const x of files.reverse()){
    const next=text+' Edited: '+x.name;
    if(fits(next))text=next;
  }
  if(!fits(text)||(!t&&!text.includes(' Edited: ')))throw Error('Handoff exceeds budget. Shorten the note or review the limit.');
  if(mode==='save')write(file,data);
  return text;
}
export function efficiency(rows){
  const sum=fn=>rows.reduce((n,r)=>n+fn(r),0);
  const input=sum(r=>r.usage?.input||0),cached=sum(r=>r.usage?.cached||0),output=sum(r=>r.usage?.output||0);
  return {sessions:new Set(rows.map(r=>r.session)).size,hints:sum(r=>r.hints),loops:sum(r=>r.loops||0),
    turns:sum(r=>r.usage?.turns||0),uncached:input-cached,cached,output,total:input+output,
    checks:sum(r=>Number(!!r.follow?.checked)),netBytes:sum(r=>r.before-r.after)};
}
