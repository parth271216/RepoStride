import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {discoverHistory,savedHistory,watchHistory} from '../src/history.mjs';
import {assist} from '../src/planner.mjs';
import {budget,library} from '../src/library.mjs';
import {serveMap} from '../src/ui.mjs';
import {related,indexProject} from '../src/project.mjs';

const bin=fileURLToPath(new URL('../bin/repostride.mjs',import.meta.url));
const jsonl=rows=>rows.map(r=>JSON.stringify(r)).join('\n')+'\n';
function setup(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'repostride10-'));
  t.after(()=>fs.rmSync(dir,{force:true,recursive:true}));
  const root=path.join(dir,'one','shop'),other=path.join(dir,'two','shop');
  const env={CODEX_HOME:path.join(dir,'cx'),CLAUDE_CONFIG_DIR:path.join(dir,'cc'),REPOSTRIDE_DECISION_HOME:path.join(dir,'prefs')};
  const cx=path.join(env.CODEX_HOME,'sessions','2026','02','03'),cc=path.join(env.CLAUDE_CONFIG_DIR,'projects','two-shop');
  for(const name of [root,other,cx,cc])fs.mkdirSync(name,{recursive:true});
  const put=(name,content='')=>fs.writeFileSync(path.join(root,name),content);
  put('login.js',"require('./common')");put('common.js',"require('./base')");put('base.js');
  put('behavior.test.js');put('second.test.js');put('tax.js');
  const save=(where,id,rows)=>fs.writeFileSync(path.join(where,id+'.jsonl'),jsonl(rows));
  const scan=(save=true)=>discoverHistory(root,save,env);
  const cli=(...args)=>JSON.parse(execFileSync(process.execPath,[bin,...args],{cwd:root,env:{...process.env,...env},encoding:'utf8'}));
  return {root,other,put,cx,cc,scan,save,env,cli};
}
const pass='# pass 2\n# fail 0\n';
function claude(cwd,sessionId){
  const rows=[];
  const add=(type,...content)=>rows.push({cwd,sessionId,type,message:{content}});
  add('user',{type:'text',text:'PRIVATE prompt'});
  for(const [id,name,input] of [['r','Read',{file_path:'common.js'}],['a','Edit',{file_path:'login.js',new_string:'PRIVATE'}],
    ['b','Bash',{command:'node --test behavior.test.js'}],['c','Bash',{command:'node --test second.test.js'}]]){
    add('assistant',{type:'tool_use',id,name,input});
    add('user',{type:'tool_result',tool_use_id:id,is_error:false,content:name==='Bash'?pass:'PRIVATE'});
  }
  return rows;
}
function codex(cwd,id){
  return [{type:'session_meta',payload:{id,cwd}},...[
    {type:'message',role:'user',content:[{type:'input_text',text:'PRIVATE task'}]},
    {type:'custom_tool_call',name:'apply_patch',call_id:'p',input:'*** Begin Patch\n*** Update File: login.js\n+PRIVATE\n*** End Patch'},
    {type:'custom_tool_call_output',call_id:'p',output:JSON.stringify({metadata:{exit_code:0},output:'PRIVATE'})},
    {type:'function_call',name:'exec_command',call_id:'x',arguments:JSON.stringify({cmd:'node --test behavior.test.js'})},
    {type:'function_call_output',call_id:'x',output:'Process exited with code 0\n'+pass}
  ].map(payload=>({type:'response_item',payload}))];
}
test('init discovers both local clients, filters prose, caches by metadata and supports forgetting',t=>{
  const {root,cc,cx,save,cli}=setup(t);
  save(cc,'a',claude(root,'PRIVATE-1'));save(cx,'b',codex(root,'PRIVATE-2'));
  assert.equal(cli('init','--no-history').history.skipped,true);
  assert.equal(fs.existsSync(path.join(root,'.repostride/history.json')),false);
  const {history:h,overview}=cli('init');
  assert.equal(overview.filesWithRepeatedEdits,0);
  assert.deepEqual([h.claude,h.codex,h.routines,h.parsed],[1,1,2,2]);
  assert.equal(cli('init').history.reused,2);
  assert.equal(cli('history','--show').routines.length,2);
  assert.doesNotMatch(fs.readFileSync(path.join(root,'.repostride/history.json'),'utf8'),/PRIVATE|two-shop|\.jsonl/);
  assert.equal(library(root).length,0);
  cli('history','--clear');
  assert.deepEqual(savedHistory(root),[]);
});
test('same basename, nested directories, mixed roots and conflicting tool scope are excluded',t=>{
  const {root,other,cc,cx,save,scan}=setup(t);
  const nested=path.join(root,'sub');fs.mkdirSync(nested);
  save(cc,'a',claude(other,'a'));save(cx,'b',codex(nested,'b'));
  save(cc,'c',[...claude(root,'c'),...claude(other,'c')]);
  save(cx,'d',[...codex(root,'d'),{type:'turn_context',payload:{cwd:other}}]);
  const rows=codex(root,'e');rows[4].payload.arguments=JSON.stringify({cmd:'node --test behavior.test.js',workdir:other});
  save(cx,'e',rows);
  assert.deepEqual(scan(false).links,[]);assert.deepEqual(scan(false).routines,[]);
  assert.ok(!fs.existsSync(path.join(root,'.repostride')));
});
test('copies, repeated scans and multiple turns in a session count once',async t=>{
  const {root,cx,save,scan,cli}=setup(t);
  const same=codex(root,'same');
  save(cx,'copy',same);save(cx,'original',[...same,...same.slice(1).map(r=>({...r,payload:{...r.payload,call_id:r.payload.call_id+'2'}}))]);
  for(let i=0;i<2;i++)assert.equal(scan().routines[0].support,1);
  assert.equal((await assist(root,'Fix login.js')).ctx,undefined);
  save(cx,'another',codex(root,'independent'));
  const next=scan();
  assert.deepEqual([next.routines[0].support,next.stats.reused,next.stats.parsed],[2,2,1]);
  assert.deepEqual(cli('init').overview.examples,['login.js']);
  const hint=await assist(root,'Fix login.js');
  assert.equal(hint.ctx,'Past checks (unverified): behavior.test.js');
  assert.equal(hint.verified,false);
  for(const q of ['Explain login.js','Fix login.js without tests','Fix tax.js','Fix login.js and tax.js','Fix login.js. Run behavior.test.js.'])
    assert.equal((await assist(root,q)).ctx,undefined);
  budget(root,hint.estimatedHint-1);assert.equal((await assist(root,'Fix login.js')).ctx,undefined);
  assert.equal(library(root).length,0);
});
test('literal module names can recover a historical check until another module makes the name ambiguous',async t=>{
  const {root,cx,save,scan,put}=setup(t);
  save(cx,'first',codex(root,'a'));save(cx,'second',codex(root,'b'));
  indexProject(root);scan();
  assert.equal((await assist(root,'Fix login')).ctx,'Past checks (unverified): login.js / behavior.test.js');
  assert.equal((await assist(root,'Fix login and checkout')).ctx,undefined);
  put('login.ts');indexProject(root);
  assert.equal((await assist(root,'Fix login')).ctx,undefined);
});
test('history accepts a login synonym with offline instructions and still respects restrictions',async t=>{
  const {root,cx,save,scan}=setup(t);
  save(cx,'one',codex(root,'a'));save(cx,'two',codex(root,'b'));indexProject(root);scan();
  assert.equal((await assist(root,'Fix sign in. Work offline, no installs.')).match,'past-checks');
  for(const q of ['Fix sign in. No installs, skip tests.','Fix sign in. Do not run tests.','Fix login artwork','Fix sign in. No tests.'])
    assert.equal((await assist(root,q)).ctx,undefined,q);
});
test('unknown, aborted and failed Codex turns never count as successful routines',t=>{
  const {root,cx,save,scan}=setup(t);
  const cases=[
    r=>r.pop(),r=>r.splice(3,1),r=>r[3].payload.output='failure',
    r=>r[5].payload.output='Process exited with code 1\n'+pass,
    r=>r[5].payload.output='Process exited with code 0\n# pass 0\n# fail 1',
    r=>r[5].payload.output='Process exited with code 0\nno summary',
    r=>r.push({type:'event_msg',payload:{type:'turn_aborted'}}),r=>r.push({type:'turn.failed'}),
    r=>r.splice(4,0,r[1]),r=>r[5].payload.call_id='z',r=>delete r[0].payload.id
  ];
  for(const change of cases){
    const r=codex(root,'one');change(r);save(cx,'trial',r);
    assert.equal(scan().routines.length,0);
  }
});
test('a later failed check blocks old routines and deleting source logs removes evidence',t=>{
  const {root,cx,save,scan}=setup(t);
  save(cx,'one',codex(root,'a'));save(cx,'two',codex(root,'b'));
  assert.equal(scan().routines[0].support,2);
  const fail=codex(root,'c');fail.at(-1).payload.output='Process exited with code 1\n';
  save(cx,'fail',fail);assert.equal(scan().routines.length,0);
  for(const f of fs.readdirSync(cx))fs.unlinkSync(path.join(cx,f));
  assert.equal(scan().links.length,0);assert.equal(related(root,'login.js').length,0);
});
test('multi-step Claude routines keep ordered actions and reject missing or failed results',t=>{
  const {root,cc,save,scan}=setup(t);
  const good=claude(root,'one');
  save(cc,'one',good);
  assert.deepEqual(scan().routines[0].steps.map(s=>s.action),['read','edit','check','check']);
  for(const i of [2,4,6,8]){
    const bad=structuredClone(good);bad[i].message.content[0].is_error=true;
    save(cc,'one',bad);assert.equal(scan().routines.length,0);
    const missing=structuredClone(good);missing.splice(i,1);
    save(cc,'one',missing);assert.equal(scan().routines.length,0);
  }
});
test('new content invalidates previous evidence including a second-level dependency',async t=>{
  const {root,cx,save,scan,put}=setup(t);
  save(cx,'one',codex(root,'a'));save(cx,'two',codex(root,'b'));scan();
  assert.ok((await assist(root,'Fix login.js')).ctx);
  put('base.js','// changed');
  assert.equal(savedHistory(root).length,0);
  save(cx,'one',[...codex(root,'a'),{type:'event_msg',payload:{type:'task_complete'}}]);
  assert.equal(scan().routines.length,0);
  assert.equal((await assist(root,'Fix login.js')).ctx,undefined);
});
test('live map keeps imported routines separate and watcher refreshes only changed logs',async t=>{
  const {root,cc,save,env}=setup(t);
  save(cc,'first',claude(root,'a'));
  const result=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{stop();reject(Error('Refresh timeout'))},4000);
    let first=true;
    const stop=watchHistory(root,r=>{
      if(first){first=false;save(cc,'next',claude(root,'b'));return}
      clearTimeout(timer);stop();resolve(r);
    },50,env);
  });
  assert.deepEqual([result.stats.parsed,result.stats.reused],[1,1]);
  const {url,server}=await serveMap(root);t.after(()=>server.close());
  const data=await (await fetch(url+'map')).json();
  assert.equal(data.items.length,0);
  assert.equal(data.routines[0].support,2);
  assert.equal(data.routines[0].verified,false);
});
