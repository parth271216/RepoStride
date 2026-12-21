import {test} from 'node:test';
import {guide,observe,plans} from '../src/procedures.mjs';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {event,hookEvent,parseLog} from '../src/events.mjs';
import {analyze,hook,init,recall,remember,available} from '../src/engine.mjs';
import {compact} from '../src/compact.mjs';
import {reuse} from '../src/reuse.mjs';
import {edits,changes} from '../src/changes.mjs';

test('change ranges reconstruct every pair of short binary-alphabet sequences',()=>{
  const seqs=Array.from({length:127},(_,i)=>(i+1).toString(2).slice(1).split(''));
  for(const old of seqs)for(const next of seqs){
    const result=old.slice();
    for(const h of edits(old,next).reverse())
      result.splice(h.start,h.end-h.start,...next.slice(h.next,h.until));
    assert.deepEqual(result,next);
  }
  assert.equal(edits(Array(2000),Array(2000)),null);
});
test('partial reads keep a full baseline, honor refresh and never store file text',t=>{
  const dir=temp(t),file=path.join(dir,'project file.txt');
  const original=Array.from({length:32},(_,i)=>'private content '+i+'\r\n').join('');
  fs.writeFileSync(file,original);
  const read=(force=false,when=1000)=>changes(dir,file,'a',force,when);
  assert.ok(read().endsWith(original));
  assert.match(read(),/Matches full/);
  fs.writeFileSync(file,original.replace('content 6\r','content SIX\r'));
  assert.match(read(),/@@ -6,3 \+6,3 @@\nprivate content 5\r\nprivate content SIX/);
  fs.writeFileSync(file,original.replace('content 7\r','content SEVEN\r'));
  assert.match(read(),/private content 6\r\nprivate content SEVEN/);
  const db=path.join(dir,'.repostride');
  for(const f of fs.readdirSync(db))assert.doesNotMatch(fs.readFileSync(path.join(db,f),'utf8'),/private content/);
  assert.match(changes(dir,file,'other'),/^\[Full/);
  assert.match(read(true),/^\[Full/);
  assert.match(read(false,301001),/^\[Full/);
  fs.writeFileSync(file,'x\n'.repeat(3001));
  assert.match(read(false,301002),/outside tracking limit/);
  fs.writeFileSync(file,original);
  assert.match(read(false,301003),/^\[Full/);
});
test('CLI changes mode refuses non-text and restores the current file on demand',t=>{
  const dir=temp(t),file=path.join(dir,'file.txt'),body='hello\n'.repeat(100);
  const args=['--session','a','file.txt'];
  fs.writeFileSync(file,body);
  assert.ok(cli(dir,['changes',...args]).stdout.endsWith(body));
  fs.writeFileSync(file,body+'é');
  assert.match(cli(dir,['changes',...args]).stdout,/^\[Changes/);
  assert.ok(cli(dir,['changes','--full',...args]).stdout.endsWith(body+'é'));
  fs.writeFileSync(file,Buffer.from([0,1]));
  assert.equal(cli(dir,['changes',...args]).status,2);
});
import {html} from '../src/report.mjs';
const bin=fileURLToPath(new URL('../bin/repostride.mjs',import.meta.url));
function temp(t){
  const p=fs.mkdtempSync(path.join(os.tmpdir(),'repostride-test-'));
  t.after(()=>fs.rmSync(p,{recursive:true,force:true}));
  return p;
}
const cli=(cwd,args,input='')=>spawnSync(process.execPath,[bin,...args],{cwd,input,encoding:'utf8',timeout:12000});
const line=(command,aggregated_output,exit_code)=>JSON.stringify({type:'item.completed',item:{type:'command_execution',command,aggregated_output,exit_code}});
const missing=line('rg hi','rg: command not found',127);
function learned(dir,file='billing.test.cjs'){
  fs.writeFileSync(path.join(dir,file),'// sample');
  const p=observe(dir,'node --test '+file,'# pass 2\n# fail 0',true);
  assert(p);
  return ['a','b'].map(id=>({id,events:[{procedure:p}]}));
}
test('two sessions, exact intent and unchanged config required',t=>{
  const dir=temp(t),r=learned(dir);
  assert.equal(guide(dir,r.slice(1),'test billing'),'');
  assert.equal(guide(dir,r,'test payments'),'');
  assert.match(guide(dir,r,'verify billing'),/billing.test.cjs/);
  assert.equal(guide(dir,r,'verify billing',()=>false),'');
  fs.writeFileSync(path.join(dir,'package.json'),'{}');
  assert.equal(plans(dir,r).length,0);
});
test('ambiguous, changed and failing tests stop recall',t=>{
  const dir=temp(t),r=learned(dir);
  assert.equal(guide(dir,[...r,...learned(dir,'billing.unit.cjs')],'test billing'),'');
  const bad=observe(dir,'node --test billing.test.cjs','failure',false);
  assert.equal(guide(dir,[...r,{id:'c',events:[{procedure:bad}]}],'test billing'),'');
  fs.writeFileSync(path.join(dir,'billing.test.cjs'),'changed');
  assert.equal(guide(dir,r,'test billing'),'');
});
test('no arbitrary commands or zero-test promotion',t=>{
  const dir=temp(t);learned(dir);
  for(const name of ['../outside.cjs','billing.test.cjs && whoami','x;echo.cjs'])
    assert.equal(observe(dir,'node --test '+name,'# pass 2\n# fail 0',true),undefined);
  assert.equal(observe(dir,'node --test billing.test.cjs','# pass 0\n# fail 0',true),undefined);
});
test('prompt hooks supply one relevant suggestion per session',t=>{
  const dir=temp(t);init(dir);learned(dir);
  for(const session_id of ['one','two'])hook({session_id,hook_event_name:'PostToolUse',tool_name:'Bash',tool_input:{command:'node --test billing.test.cjs'},tool_response:{exit_code:0,output:'# pass 1\n# fail 0'}},dir);
  const q={session_id:'three',hook_event_name:'UserPromptSubmit',prompt:'test billing'};
  assert.match(hook(q,dir).hookSpecificOutput.additionalContext,/billing/);
  assert.deepEqual(hook(q,dir),{});
});
test('partial reuse retains changed lines, avoids reference chains',()=>{
  const h=[],prefix=Array.from({length:14},(_,i)=>'fixed '+i+' '+'.'.repeat(56)+'\n').join('');
  reuse(h,prefix+'prior',true);
  const next=reuse(h,prefix+'new result',true);
  assert.equal(next.blocks,1);assert.match(next.text,/new result/);
  assert.equal(h[1].key,null);assert.equal(h[1].lines[0],null);
  assert.equal(reuse(h,prefix+'error',false).text,prefix+'error');
});
test('live meter counts cached input once',t=>{
  const s=JSON.stringify({type:'turn.completed',usage:{input_tokens:18,cached_input_tokens:9,output_tokens:2}});
  const r=cli(temp(t),['meter'],s+'\n'+s);
  assert.deepEqual(JSON.parse(r.stdout.trim().split('\n')[1]),{turn:2,input:36,cached:18,uncached:18,output:4,total:40});
});
test('meter passthrough keeps JSON lines apart from metrics',t=>{
  const s='{"type":"turn.completed","usage":{"input_tokens":2,"output_tokens":3}}';
  const r=cli(temp(t),['meter','--pass'],s);
  assert.equal(r.stdout.trim(),s);assert.match(r.stderr,/5 tokens/);
});
test('mix Claude and Codex histories in one project',t=>{
  const dir=temp(t);init(dir);
  const claude=parseLog(JSON.stringify(['rg','grep'].flatMap((name,i)=>[
    {type:'assistant',message:{content:[{type:'tool_use',name:'Bash',input:{command:name},id:name}]}},
    {type:'user',message:{content:[{type:'tool_result',tool_use_id:name,content:i?'match':'rg: command not found',is_error:!i}]}}
  ])));
  remember(dir,[claude,pair()]);
  const r=analyze(recall(dir),x=>x==='grep');
  assert.deepEqual(r.workflows[0].sources,['Claude','Codex']);assert.equal(r.hints.length,1);
});
test('persisted reuse window recognizes only unchanged spans',t=>{
  const dir=temp(t),code='console.log(Array.from({length:10},(_,i)=>i+"a".repeat(65)+"\\n").join("")+process.argv[1])';
  const run=x=>cli(dir,['run','--session','dev','--',process.execPath,'-e',code,x]);
  assert.match(run('first').stdout,/first/);
  const changed=run('second');assert.match(changed.stdout,/unchanged lines/);assert.match(changed.stdout,/second/);
});
test('read skips unchanged files but refreshes after edits',t=>{
  const dir=temp(t),file=path.join(dir,'data.txt');
  const read=()=>cli(dir,['read','--session','one','data.txt']).stdout;
  fs.writeFileSync(file,'original');
  assert.equal(read(),'original');assert.match(read(),/unchanged/);
  fs.writeFileSync(file,'edited text');assert.equal(read(),'edited text');
  assert.equal(cli(dir,['read','data.txt']).stdout,'edited text');
});
const pair=(id='a')=>parseLog(missing+'\n'+line('grep '+id,'found',0));
test('Codex JSONL keeps cached input within input',()=>{
  const a=parseLog(missing+'\n'+JSON.stringify({type:'turn.completed',usage:{input_tokens:50,cached_input_tokens:40,output_tokens:6}}));
  assert.deepEqual([a.input,a.cached,a.output],[50,40,6]);assert.equal(a.events[0].subject,'rg');
});
test('Claude transcript pairs Bash calls only',()=>{
  const a=parseLog(JSON.stringify([{type:'assistant',message:{content:[{type:'tool_use',name:'Bash',input:{command:'rg'},id:'1'}]}},{type:'user',message:{content:[{type:'tool_result',tool_use_id:'1',content:'rg: command not found',is_error:true}]}}]));
  assert.equal(a.events[0].subject,'rg');
});
test('parallel actions do not imply recovery',()=>{
  const log=parseLog(JSON.stringify({messages:[{extra:{actions:[{tool_call_id:'a',command:'rg'},{tool_call_id:'b',command:'grep'}]}},{call_id:'a',extra:{raw_output:'rg: command not found',returncode:127}},{tool_call_id:'b',extra:{raw_output:'hi',returncode:0}}]}));
  assert.equal(analyze([log]).paths.length,0);
});
test('invalid input and empty logs are rejected',()=>{
  for(const x of ['','[','{}','null','\nnope','{"role":"user"}'])assert.throws(()=>parseLog(x));
});
test('one candidate and duplicate cannot generate a hint',()=>{
  const r=analyze([pair(),pair()],x=>x==='grep');assert.equal(r.duplicates,1);
  assert.equal(r.paths[0].state,'candidate');assert.deepEqual(r.hints,[]);
});
test('two independent log files, matching local state',()=>{
  assert.equal(analyze([pair(),pair('b')],x=>x==='grep').hints.length,1);
});
test('changed or incompatible environment removes advice',()=>{
  for(const available of [()=>true,()=>false,null])assert.deepEqual(analyze([pair(),pair('b')],available).hints,[]);
});
test('do not pair separate files or distant events',()=>{
  const ok=line('grep','found',0), other=line('ls','ok',0);
  assert.equal(analyze([parseLog(missing),parseLog(ok)]).paths.length,0);
  assert.equal(analyze([parseLog([missing,other,other,ok].join('\n'))]).paths.length,0);
});
test('failed output may be expected, zero status cannot trigger a warning',()=>{
  assert.equal(event('grep','rg: command not found',0,1).category,'success');
  assert.equal(event('x','',1,1).category,'other');
});
test('recognizes PowerShell and Python errors',()=>{
  assert.equal(event('rg',"The term 'rg' is not recognized as the name of a cmdlet",1,1).subject,'rg');
  assert.equal(event('python',"ModuleNotFoundError: No module named 'pytest'",1,1).subject,'pytest');
});
test('hook input respects status and unsupported responses',()=>{
  assert.equal(hookEvent({tool_response:'no code'}),null);
  assert.equal(hookEvent({tool_response:'Exit code: 127\nrg: command not found'}).subject,'rg');
  assert.equal(hookEvent({hook_event_name:'PostToolUseFailure',error:'rg: command not found'}).subject,'rg');
});
test('local memory deduplicates and removes command bodies',t=>{
  const dir=temp(t);init(dir);const log=pair('PRIVATE_WORD');
  assert.equal(remember(dir,[log,log]),1); assert.equal(recall(dir).length,1);
  const disk=fs.readFileSync(path.join(dir,'.repostride',log.id+'.json'),'utf8');
  assert(!disk.includes('PRIVATE_WORD'));assert.equal(analyze(recall(dir)).paths.length,1);
});
test('hook records stay local and support per-session reporting',t=>{
  const dir=temp(t);init(dir);
  for(const id of ['first','second']){
    for(const [command,output,exit_code] of [['rg','rg: command not found',127],['grep','found',0]]){
      hook({session_id:id,tool_use_id:command,hook_event_name:'PostToolUse',tool_name:'Bash',tool_input:{command},tool_response:{output,exit_code}},dir);
    }
  }
  assert.equal(recall(dir).length,2);assert.equal(analyze(recall(dir)).commands,4);
});
test('hook does nothing when project has no memory',t=>{
  const r=cli(temp(t),['hook'],'{"hook_event_name":"SessionStart"}');
  assert.equal(r.status,0);assert.deepEqual(JSON.parse(r.stdout),{});
});
test('no sensitive free text in reports or graph',()=>{
  const log=parseLog(line('run PRIVATE_WORD',"<script>PRIVATE_WORD</script>\nModuleNotFoundError: No module named 'PRIVATE_WORD'",1));
  const report=analyze([log]);
  assert(!JSON.stringify(report).includes('PRIVATE_WORD'));assert(!html(report,'Report').includes('PRIVATE_WORD'));
});
test('PATH checks only known commands',()=>{
  assert.equal(available('node',{PATH:path.dirname(process.execPath)}),true);
  assert.equal(available('unexpected'),false);
  assert.equal(available('rg',{PATH:''}),false);
});
test('never remove unrecognized or short outputs',()=>{
  for(const s of ['','é😀\r\n','\0binary','1\n2\n','PASS a.js\n','warning\n'.repeat(8),'FAIL test runner\n'.repeat(8),'x\n'.repeat(4)])assert.equal(compact(s).text,s);
});
test('folds long duplicate runs, retains first and last',()=>{
  const s='Downloading the same resource again\r\n';
  assert.equal(compact(s.repeat(10)).text,s+'[RepoStride folded 8 identical lines]\r\n'+s);
});
test('test compaction preserves diagnostics and boundaries',()=>{
  const s=Array.from({length:60},(_,i)=>i===13?'not ok 13 - broken case':i===40?'ok 40 - special # SKIP':'ok '+i+' - pass').join('\n');
  const r=compact(s);assert(r.after<r.before);assert.match(r.text,/not ok 13/);assert.match(r.text,/# SKIP/);
  assert.match(r.text,/ok 59/);assert(!r.text.endsWith('\n'));
});
test('only large exact successes can become references',()=>{
  const h=[],large='Z'.repeat(800);
  assert(!reuse(h,large,false).hit);assert(!reuse(h,large,true).hit);assert(reuse(h,large,true).hit);
  assert(!reuse(h,large,false).hit);assert(!reuse(h,large,true,'different source').hit);
  for(let i=0;i<12;i++)reuse(h,'no',true);
  assert(!reuse(h,large,true).hit);
});
test('browser and CLI estimates avoid crossing Codex threads',()=>{
  const v=line('git status','a'.repeat(600),0);
  const r=parseLog(v+'\n{"type":"thread.started"}\n'+v);
  assert.equal(analyze([r]).repeats,0);
});
test('live wrapper preserves exit status, stderr and arguments',t=>{
  const r=cli(temp(t),['run','--',process.execPath,'-e','console.log(process.argv[1]);console.error("problem");process.exitCode=7','one & two']);
  assert.equal(r.status,7);assert.equal(r.stdout.trim(),'one & two');assert.match(r.stderr,/problem/);
});
test('wrapper keeps a new raw copy and refuses overwrite',t=>{
  const cwd=temp(t),args=['compact','--save','raw.txt'],s='long repeated entry for folding\n'.repeat(30);
  const r=cli(cwd,args,s);assert.equal(r.status,0);assert.match(r.stdout,/folded/);
  assert.equal(cli(cwd,args,'wrong').status,2);assert.equal(fs.readFileSync(path.join(cwd,'raw.txt'),'utf8'),s);
});
test('session memory in a live process supports bypass',t=>{
  const cwd=temp(t),args=['run','--session','trial','--',process.execPath,'-e','console.log("a".repeat(600))'];
  assert.equal(cli(cwd,args).stdout.trim().length,600);
  assert.match(cli(cwd,args).stdout,/identical stdout/);
  assert.equal(cli(cwd,['run',...args.slice(3)]).stdout.trim().length,600);
  assert.equal(analyze(recall(cwd)).repeats,1);
});
test('pipeline supports stdin and offline HTML',t=>{
  const cwd=temp(t);
  assert.equal(JSON.parse(cli(cwd,['doctor','-','--json'],missing).stdout).commands,1);
  assert.equal(cli(cwd,['demo','--html','test.html']).status,0);
  assert.match(fs.readFileSync(path.join(cwd,'test.html'),'utf8'),/Sample workspace/);
});
