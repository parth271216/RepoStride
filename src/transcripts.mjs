import fs from 'node:fs';
import path from 'node:path';
import {normalize,outcome} from './procedures.mjs';
import {safeFile} from './project.mjs';
import {testPath} from './team.mjs';
import {digest} from './events.mjs';

// Only tool calls and corresponding results supply evidence. Text blocks,
// including Codex input_text, are turn boundaries, never retrieval content.
function codexResult(raw){
  if(typeof raw!=='string')return {};
  try{
    const obj=JSON.parse(raw);
    return {ok:obj?.metadata?.exit_code===0,body:typeof obj?.output==='string'?obj.output:''};
  }catch{}
  const header=/^(?:Chunk ID: [^\n]+\r?\n)?(?:Wall time: [^\n]+\r?\n)?(?:Process exited with code |Exit code: )(\d+)(?:\r?\n|$)/.exec(raw);
  if(header)return {ok:header[1]==='0',body:raw.slice(header[0].length)};
  return {ok:false,body:raw};
}

export function parseTranscript(root,format,text){
  const checked=new Set();
  const same=d=>{
    if(checked.has(d))return true;
    if(typeof d!=='string'||!path.isAbsolute(d)||fs.realpathSync.native(d)!==root)return false;
    checked.add(d);return true;
  };
  const routes=[],links=[],failures=new Set(),calls=new Set();
  let session,bound=false,pending,steps=[],edits=[],weak=false,invalid=false;
  function reset(){
    steps=[];edits=[];pending=undefined;weak=false;invalid=false;
  }
  function end(){
    if(!invalid&&!pending&&!weak&&steps.at(-1)?.action==='check'&&routes.length<100)
      routes.push(steps);
    reset();
  }
  function fileName(f){
    if(typeof f!=='string'||f.length>4096||/(^|[\\/])\.\.([\\/]|$)/.test(f))return;
    const rel=path.relative(root,path.resolve(root,f)).split(path.sep).join('/');
    if(!safeFile(root,rel))return;
    for(let dir=path.dirname(rel);dir!=='.';dir=path.dirname(dir)){
      if(fs.existsSync(path.join(root,dir,'.git')))return;
    }
    return rel;
  }
  function call(id,name,args){
    if(pending){invalid=true;pending=undefined}
    if(typeof id==='string'&&id){
      if(calls.has(id))throw Error('Repeated call ID');
      calls.add(id);
    }else weak=true;
    let files=[],action;
    if(name==='apply_patch'){
      const patch=String(args);
      if(/^\*\*\* (?:Delete File|Move to):/m.test(patch)){invalid=true;return}
      files=Array.from(patch.matchAll(/^\*\*\* (?:Update|Add) File: ([^\r\n]+)$/gm),m=>m[1]);
      action='edit';
    }else if(['Edit','MultiEdit','Write','Read'].includes(name)){
      files=[args.file_path];action=name==='Read'?'read':'edit';
    }else if(name==='Bash'||name==='exec_command'){
      const raw=args.cmd??args.command;
      if(typeof raw!=='string'||raw.length>1024){invalid=true;return}
      const command=normalize(raw,root),test=testPath(command);
      if(test&&fileName(test)){
        pending={id,action:'check',test,command};
        return;
      }
      const read=/^(?:cat|Get-Content) ([\w./-]+)$/.exec(command);
      if(!read){invalid=true;edits=[];return}
      files=[read[1]];action='read';
    }else{invalid=true;edits=[];return}
    files=files.map(fileName);
    if(!files.length||files.length>6||files.some(f=>!f)){invalid=true;edits=[];return}
    if(action==='edit')edits.push(...files);
    if(typeof id!=='string'||!id)return; // Legacy, unpaired edits can supply review-only links.
    pending={id,action,files};
  }
  function finish(id,ok,body){
    if(!pending||!id||id!==pending.id)return;
    const p=pending;pending=undefined;
    if(p.action==='check'){
      const pass=outcome(p.command,body,ok,'history')?.pass;
      if(!ok||pass===false){
        failures.add(p.test);edits=[];invalid=true;return;
      }
      for(const source of edits)if(links.length<200)links.push({source,test:p.test});
      edits=[];
      if(!pass||!steps.some(s=>s.action==='edit')){invalid=true;return}
      steps.push({action:'check',command:p.command});
    }else{
      if(!ok){invalid=true;edits=[];return}
      for(const file of p.files)steps.push({action:p.action,file});
    }
    if(steps.length>16)invalid=true;
  }
  for(const line of text.split(/\r?\n/)){
    if(!line.trim())continue;
    const e=JSON.parse(line),p=e.payload;
    for(const d of [e.cwd,e.workdir,e.projectPath,p?.cwd,p?.workdir])if(d!==undefined&&!same(d))return;
    const sid=format==='codex'?(e.type==='session_meta'?p?.id:undefined):e.sessionId;
    if(sid!==undefined){
      if(typeof sid!=='string'||!sid||sid.length>256||session&&sid!==session)return;
      session=sid;
    }
    if(format==='codex'){
      if(e.type==='session_meta'){
        if(bound||!same(p?.cwd))return;
        bound=true;
      }
      if(!bound)continue;
      if(e.type==='turn_context'||e.type==='event_msg'&&p?.type==='task_complete'){end();continue}
      if(e.type==='turn.failed'||e.type==='event_msg'&&['turn_aborted','task_failed'].includes(p?.type)){reset();continue}
      if(e.type!=='response_item')continue;
      if(p.type==='message'&&p.role==='user')end();
      if(p.type==='function_call'||p.type==='custom_tool_call'){
        const args=p.type==='custom_tool_call'?p.input:JSON.parse(p.arguments);
        if(args?.workdir!==undefined&&!same(args.workdir)||args?.cwd!==undefined&&!same(args.cwd))return;
        call(p.call_id,p.name,args);
      }
      if(['function_call_output','custom_tool_call_output'].includes(p.type)){
        const {ok,body}=codexResult(p.output);
        finish(p.call_id,ok,body);
      }
    }else{
      if(!['assistant','user'].includes(e.type))continue;
      if(!same(e.cwd)||e.isSidechain)return;
      bound=true;
      if(!Array.isArray(e.message?.content)){if(e.type==='user')end();continue}
      for(const part of e.message.content){
        if(e.type==='user'&&['text','input_text'].includes(part.type))end();
        if(e.type==='assistant'&&part.type==='tool_use'){
          for(const d of [part.input?.cwd,part.input?.workdir])if(d!==undefined&&!same(d))return;
          call(part.id,part.name,part.input||{});
        }
        if(e.type==='user'&&part.type==='tool_result'){
          const body=Array.isArray(part.content)?part.content.map(c=>c.text||'').join('\n'):part.content;
          finish(part.tool_use_id,part.is_error===false,body);
        }
      }
    }
  }
  end();
  if(!bound)return;
  return {session:session?digest(format+'/'+session):null,routes,links,failures:[...failures].slice(0,200)};
}
