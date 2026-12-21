import {spawn} from 'node:child_process';
import fs from 'node:fs';
import {randomBytes} from 'node:crypto';
import {tracker,rememberUse} from './location.mjs';
import {focus} from './query.mjs';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import path from 'node:path';
import {recordOutcome,indexProfiles,library,capture,metric,budget,autoMode,annotate} from './library.mjs';
import {closeModel,embed} from './semantic.mjs';
import {assist,brief,adapt} from './planner.mjs';
import {normalize,observe} from './procedures.mjs';
import {shellCommand} from './events.mjs';
import {track,handoff} from './continuity.mjs';
import {learnCost} from './library.mjs';

// Recognize only this launcher's own suggested wrapper. Do not reinterpret
// arbitrary commands that happen to contain a test command as a substring.
function observedCommand(raw,wrapper){
  const cmd=shellCommand(raw).replace(/^\/(?:usr\/)?bin\/(?:ba|z)?sh -lc '([^'\r\n]+)'$/,'$1');
  return wrapper&&cmd===wrapper.wrapped?wrapper.command:cmd;
}
export function compactHint(hint,selected,limit){
  if(!selected||!hint?.endsWith(selected.command))return;
  const command=selected.command;
  const wrapped='repostride run --session '+randomBytes(6).toString('hex')+' -- '+command;
  const ctx='Prior check: '+wrapped;
  if(Math.ceil(Buffer.byteLength(ctx)/4)>limit)return;
  return {ctx,command,wrapped};
}
// A direct group invocation can show that a hint was used. Never turn
// grouped output into a verified pass or a new executable procedure.
export function groupedUse(command,ok){
  const used=new Set();
  if(!ok||command.length>1024||command.includes('..'))return used;
  const m=/^(node --test|(?:python3? -m )?pytest) ((?:[\w./-]+\s){1,15}[\w./-]+)$/.exec(command);
  if(!m||/[\r\n]/.test(command))return used;
  for(const arg of m[2].split(' ')){
    const path=arg.replace(/^\.\//,'');
    if(!/^[\w][\w./-]*\.(?:[cm]?js|py)$/.test(path))return new Set();
    used.add(m[1]+' '+path);
  }
  return used;
}
export function recorder(root,prompt='',waitForExit=false,wrapper){
  let session,turn,active=false;
  // Keep positive evidence in memory until the turn and launcher succeed.
  // Failed checks still invalidate previous advice immediately.
  const pending=new Map();
  let completed=false;
  function finish(ok){
    if(ok&&completed)for(const commit of pending.values())commit();
    pending.clear();
    completed=false;
  }
  function receive(event){
    if(event.type==='thread.started'){finish(false);active=false;session=event.thread_id}
    if(event.type==='turn.started'){finish(false);turn=randomBytes(12).toString('hex');active=true}
    if(event.type==='turn.failed'||event.type==='error'){active=false;finish(false)}
    if(event.type==='turn.completed'){
      completed=active;
      active=false;
      if(!waitForExit)finish(true);
    }
    if(!session||!active||event.type!=='item.completed')return;
    const row={session_id:session,turn_id:String(turn),prompt};
    const item=event.item;
    if(item?.type==='file_change'){
      pending.clear();
      if(item.status!=='completed')return capture(root,row,null,false);
      for(const change of item.changes){
        if(!['add','update'].includes(change.kind))continue;
        const file=path.relative(root,path.resolve(root,change.path));
        if(file.startsWith('..')||path.isAbsolute(file))continue;
        capture(root,{...row,tool_name:'Edit',tool_input:{file_path:file}},null,true);
      }
    }else if(item?.type==='command_execution'&&Number.isInteger(item.exit_code)){
      const command=observedCommand(item.command,wrapper);
      const ok=item.exit_code===0;
      const check=observe(root,command,item.aggregated_output||'',ok);
      if(!ok||check?.pass===false)pending.clear();
      capture(root,{...row,tool_name:'Bash',tool_input:{command}},check,ok,(id,commit)=>{
        if(pending.size<32)pending.set(id,commit);
      });
    }
  }
  receive.finish=finish;
  return receive;
}

export async function launch(root,args,solve=false){
  const observeOnly=!solve&&args[0]==='--observe';
  if(observeOnly)args=args.slice(1);
  const compact=!solve&&!observeOnly&&args[0]==='--compact';
  if(compact)args=args.slice(1);
  const write=args[0]==='--write';
  const rest=write?args.slice(1):args;
  const transfer=solve&&rest[0]==='--template';
  const prompt=rest[transfer?3:0];
  if(rest.length!==(transfer?4:1)||!prompt?.trim()||prompt.startsWith('-'))
    throw Error('Use repostride codex [--write] "task" or repostride solve [--write] [--template FILE MODULE] "task"');
  const initialized=fs.existsSync(path.join(root,'.repostride'));
  if(!initialized)throw Error('Run repostride setup in this project first.');
  let hint,selected,wrapper,tracking,feedbackKey,outcome='unused';
  const combined=new Map();
  if(!observeOnly&&!transfer&&prompt.trim()==='Continue RepoStride handoff'){
    hint=handoff(root);
  }else if(transfer){
    hint=brief(adapt(root,rest[1],rest[2]));
    if(Math.ceil(Buffer.byteLength(hint)/4)>budget(root))throw Error('Transferred plan exceeds the project reminder budget. Preview with repostride adapt.');
  }else if(!observeOnly){
    const result=await assist(root,prompt,solve);
    if(result.warning)console.error('RepoStride · '+result.warning);
    hint=result.ctx;
    if(hint&&result.ids){
      for(const item of library(root))if(item.state==='ready'&&result.ids.includes(item.id))
        combined.set(item.id,{command:item.command,outcome:'unused'});
    }
    if(hint&&result.id)selected=library(root).find(s=>s.id===result.id&&s.state==='ready');
    const source=result.source||selected?.writes[0];
    const test=result.test||selected?.command.split(' ').at(-1);
    if(hint&&source&&test){
      tracking=tracker(root,source,test);
      feedbackKey=result.feedbackKey;
    }
    if(selected&&!compact&&result.level==='route'&&hint.startsWith('Prior: ')){
      const direct=hint.replace('Prior: ','Try prior steps first: ');
      if(Math.ceil(Buffer.byteLength(direct)/4)<=Math.min(budget(root),result.ceiling??0))hint=direct;
    }
    if(compact&&selected){
      wrapper=compactHint(hint,selected,Math.min(budget(root),result.ceiling??0));
      if(wrapper)hint=wrapper.ctx;
    }
  }
  await closeModel();
  const task=hint?prompt+'\n'+hint:prompt;
  const child=spawn('codex',['exec','--ephemeral','--sandbox',write?'workspace-write':'read-only','--json',task],
    {cwd:root,stdio:['ignore','pipe','inherit'],shell:false});
  const closed=once(child,'close');
  const record=recorder(root,prompt,true,wrapper);

  const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
  let broken=false,session,passed=false,completed=false,commands=0,ranTool=false,usage,turns=0;
  child.once('spawn',()=>console.error('RepoStride · '+(hint||'No reminder')));
  const consume=async()=>{
    for await(const line of lines){
      if(!process.stdout.write(line+'\n'))await once(process.stdout,'drain');
      if(broken)continue;
      try{
        const event=JSON.parse(line);
        if(event.type==='item.completed')tracking?.record(event.item);
        if(event.type==='thread.started')session=event.thread_id;
        if(event.type==='turn.started')commands=0;
        if(event.type==='item.completed'&&event.item?.type==='command_execution'){commands++;ranTool=true}
        if(session&&event.type==='turn.completed'){
          const u=event.usage;
          turns++;
          usage={commands,input:u?.input_tokens,cached:u?.cached_input_tokens,output:u?.output_tokens};
          metric(root,{session_id:session},'turn',0,0,{...usage,cached:usage.cached??0});
          commands=0;
        }
        if(event.type==='turn.completed')completed=true;
        if(event.type==='turn.failed'||event.type==='error'){completed=false;broken=true}
        if(event.type==='item.completed'&&event.item?.type==='command_execution'&&event.item.exit_code===0)passed=true;
        if(hint&&event.type==='thread.started')metric(root,{session_id:event.thread_id},'hint',0,Buffer.byteLength(hint));
        if(selected&&event.type==='item.completed'&&event.item?.type==='command_execution'&&
           normalize(observedCommand(event.item.command,wrapper),root)===selected.command){
          const check=observe(root,selected.command,event.item.aggregated_output||'',event.item.exit_code===0);
          if(check)outcome=check.pass?'passed':'failed';
        }
        record(event);
        if(session&&event.type==='item.completed')try{
          const item=event.item;
          if(item.type==='file_change'&&item.status==='completed')
            track(root,session,'launcher',{files:item.changes.filter(c=>['add','update'].includes(c.kind)).map(c=>c.path),ok:true,id:item.id});
          if(item.type==='command_execution'&&Number.isInteger(item.exit_code)){
            const command=observedCommand(item.command,wrapper),ok=item.exit_code===0;
            const check=observe(root,command,item.aggregated_output||'',ok);
            const used=groupedUse(command,ok);
            if(outcome==='unused'&&selected&&used.has(selected.command))outcome='used';
            for(const target of combined.values())
              if(target.outcome==='unused'&&used.has(target.command))target.outcome='used';
            if(check)for(const target of combined.values())
              if(target.command===check.command)target.outcome=check.pass?'passed':'failed';
            const warning=track(root,session,'launcher',{command,ok,id:item.id,check});
            if(warning)console.error('RepoStride · '+warning);
          }
        }catch{}
      }catch{
        broken=true;
        console.error('RepoStride · Recording stopped after an event or storage error.');
      }
    }
  };
  const [[code]]=await Promise.all([closed,consume()]);
  try{record.finish(code===0&&!broken&&completed)}
  catch{broken=true;console.error('RepoStride · Unable to verify final changes.')}
  if(code===0&&!broken&&completed&&session&&prompt.length<=4096){
    if(tracking){
      metric(root,{session_id:session},'follow',0,0,tracking.evidence);
      try{if(feedbackKey&&write&&ranTool)rememberUse(root,feedbackKey,tracking.evidence)}
      catch{console.error('RepoStride · Unable to record hint use.')}
    }
    try{
      // A turn without a shell command provides no test-use evidence.
      if(ranTool&&selected)recordOutcome(root,selected.id,prompt,outcome);
      if(ranTool)for(const [id,item] of combined)recordOutcome(root,id,prompt,item.outcome);
      if(write&&turns===1&&passed&&(!hint||selected&&outcome==='passed'))
        learnCost(root,session,prompt,selected?.id,usage);
    }
    catch{console.error('RepoStride · Feedback unavailable.')}
    try{if(passed&&autoMode(root)){
      annotate(root,session,await embed(focus(prompt)));
      await indexProfiles(root,embed,session);
    }}
    catch{console.error('RepoStride · Optional semantic learning unavailable.')}
  }
  process.exitCode=code??1;
}
