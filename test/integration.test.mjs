import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {configure} from '../src/setup.mjs';
import {guide,observe,sequenceGraph,workflows,preflight} from '../src/procedures.mjs';
import {init,hook,recall} from '../src/engine.mjs';
import {hookEvent} from '../src/events.mjs';
import {reuse} from '../src/reuse.mjs';

test('visible offsets remain accurate when the previous output already contains a reference',()=>{
  const lines=prefix=>Array.from({length:10},(_,i)=>prefix+i+' '+'.'.repeat(52)+'\n').join('');
  const a=lines('A'),b=lines('B'),h=[];
  reuse(h,a,true);
  const second=reuse(h,a+b,true);
  const third=reuse(h,b,true);
  assert.equal(second.blocks,1);
  assert.match(third.text,/unchanged lines 2–11 from 1 wrapped/);
  assert.equal(second.text.split('\n').slice(1,11).join('\n')+'\n',b);
});
test('ignore exit codes embedded in ordinary output and malformed status fields',()=>{
  for(const tool_response of [{stdout:'Exit code: 0'},{exit_code:''},'sample Exit code: 0']){
    assert.equal(hookEvent({tool_response}),null);
  }
});
test('decline unrelated requests before accessing history',()=>{
  const forbidden=()=>assert.fail('history accessed');
  for(const s of ['Hello','don’t test cart','check the cart README for typos','explain the cart test']){
    assert.equal(guide('.',forbidden,s),'');
  }
});
test('a failed spec run retires the plain command without promotion in reverse',t=>{
  const root=fixture(t);
  fs.writeFileSync(path.join(root,'cart.test.cjs'),'// unchanged');
  const ok='# pass 1\n# fail 0';
  const flagged='node --test --test-reporter=spec cart.test.cjs';
  assert.equal(observe(root,flagged,ok,true),undefined);
  const plain='node --test cart.test.cjs';
  const logs=['a','b'].map(id=>({id,events:[{procedure:observe(root,plain,ok,true)}]}));
  assert.equal(guide(root,logs,'test cart',undefined,true),'cart.test.cjs');
  logs.push({id:'c',events:[{procedure:observe(root,flagged,'# fail 1',false)}]});
  assert.equal(guide(root,logs,'test cart',undefined,true),'');
});
test('scoped script calls from unrelated prompt turns are not one workflow',t=>{
  const {root,run}=pathTrial(t,['lint:cart','test:cart']);
  const logs=[run('one'),run('two')];
  assert.equal(workflows(root,logs).length,1);
  for(const log of logs)log.events.forEach(({procedure:p},i)=>p.request=String(i));
  assert.equal(workflows(root,logs).length,0);
});
test('status notices mismatched event matchers and init repairs them',t=>{
  const root=fixture(t);
  configure(root,'init','codex');
  const f=path.join(root,'.codex','hooks.json');
  const v=JSON.parse(fs.readFileSync(f,'utf8'));
  v.hooks.PostToolUse[0].matcher='Other';
  fs.writeFileSync(f,JSON.stringify(v));
  assert.match(configure(root,'status','codex'),/partial/);
  configure(root,'init','codex');
  assert.match(configure(root,'status','codex'),/configured/);
});
import {event} from '../src/events.mjs';
import {compact} from '../src/compact.mjs';
test('integration and unit suites are discoverable with a read-only instruction',t=>{
  const root=fixture(t);
  const rows=['unit','integration'].map(k=>{
    fs.writeFileSync(path.join(root,k+'.test.mjs'),'// example');
    return {procedure:observe(root,'node --test '+k+'.test.mjs','# pass 1\n# fail 0',true)};
  });
  const logs=['s1','s2'].map(id=>({id,events:rows}));
  for(const name of ['integration','unit']){
    assert.equal(guide(root,logs,'Run the '+name+' tests. Do not modify project files.',undefined,true),name+'.test.mjs');
    assert.equal(guide(root,logs,'Do not run '+name+' tests'),'');
  }
  assert.equal(guide(root,logs,'Run the tests except integration'),'');
});
test('Codex shell wrapper preserves literal commands and rejects compound procedures',t=>{
  const root=fixture(t);
  fs.writeFileSync(path.join(root,'billing.test.cjs'),'// fixture');
  const cmd='"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command \'node --test .\\billing.test.cjs\'';
  const summary='ℹ pass 2\nℹ fail 0';
  assert.equal(event(cmd,summary,0,1).name,'node');
  assert.equal(observe(root,cmd,summary,true).command,'node --test billing.test.cjs');
  assert.equal(observe(root,cmd.replace('.cjs','.cjs; echo more'),summary,true),undefined);
});
test('Node test titles describing errors fold only on explicit success',()=>{
  const passing=Array.from({length:12},(_,i)=>'✔ handles error message '+i+' (3.45ms)\n').join('');
  const r=compact(passing+'✖ failed diagnostic (1.5ms)\nError: expected true\n'+passing);
  assert.equal(r.passes,20);assert.match(r.text,/✖ failed diagnostic/);assert.match(r.text,/Error: expected true/);
});
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'RepoStride project '));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
test('project integration preserves unrelated settings and supports removal',t=>{
  const root=fixture(t);
  const file=path.join(root,'.claude','settings.local.json');
  fs.mkdirSync(path.dirname(file));
  const prior={env:{DEMO:'1'},hooks:{PostToolUse:[{matcher:'Bash',hooks:[{type:'command',command:'other-hook'}]}]}};
  fs.writeFileSync(file,JSON.stringify(prior));
  configure(root,'init','both');
  const saved=fs.readFileSync(file,'utf8');
  configure(root,'init','both');
  assert.equal(fs.readFileSync(file,'utf8'),saved);
  assert.equal(JSON.parse(saved).hooks.PostToolUse.length,2);
  assert.equal(configure(root,'status').match(/configured/g).length,2);
  configure(root,'disconnect');
  assert.deepEqual(JSON.parse(fs.readFileSync(file)),prior);
  assert.equal(configure(root,'status').match(/off/g).length,2);
});
test('invalid second agent settings leave the first untouched',t=>{
  const root=fixture(t);
  fs.mkdirSync(path.join(root,'.claude'));
  fs.writeFileSync(path.join(root,'.claude','settings.local.json'),'{bad');
  assert.throws(()=>configure(root,'init','both'));
  assert(!fs.existsSync(path.join(root,'.codex','hooks.json')));
});
test('installed hook runtime learns across agent formats with spaces in paths',t=>{
  const root=fixture(t);
  configure(root,'init','both');
  fs.writeFileSync(path.join(root,'subtotal.test.js'),'// unchanged');
  const run=(agent,row)=>{
    const p=agent==='codex'?'.codex/hooks.json':'.claude/settings.local.json';
    const command=JSON.parse(fs.readFileSync(path.join(root,p))).hooks[row.hook_event_name][0].hooks[0].command;
    const [,node,bin,client]=command.match(/^"([^"]+)" "([^"]+)" hook (claude|codex)$/);
    assert.equal(client,agent);
    const result=spawnSync(node,[bin,'hook',agent],{cwd:root,input:JSON.stringify(row),encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    return JSON.parse(result.stdout);
  };
  const base={hook_event_name:'PostToolUse',tool_name:'Bash',tool_input:{command:'node --test subtotal.test.js'}};
  run('codex',{...base,session_id:'1',tool_response:'Exit code: 0\nOutput:\n# pass 2\n# fail 0'});
  run('claude',{...base,session_id:'2',tool_response:{stdout:'# pass 2\n# fail 0',interrupted:false}});
  const q={hook_event_name:'UserPromptSubmit',prompt:'test subtotal',session_id:'3'};
  assert.equal(run('codex',q).hookSpecificOutput.additionalContext,'subtotal.test.js');
  assert.deepEqual(run('codex',q),{});
  run('claude',{...base,session_id:'4',hook_event_name:'PostToolUseFailure',error:'failed'});
  assert.deepEqual(run('claude',{...q,session_id:'5'}),{});
});
test('learn ordered script paths, retire on failure and drift',t=>{
  const root=fixture(t);init(root);
  const manifest=path.join(root,'package.json');
  fs.writeFileSync(manifest,JSON.stringify({scripts:{lint:'eslint .',build:'tsc'}}));
  const logs=['first','second'].map(id=>({id,events:['npm run lint','npm run build'].map(cmd=>({procedure:observe(root,cmd,'',true)}))}));
  assert.equal(sequenceGraph(root,logs)[0].sessions,2);
  assert.match(guide(root,logs,'lint and build'),/npm run lint → npm run build/);
  assert.equal(guide(root,logs,'skip build'),'');
  assert.equal(observe(root,'npm run publish','',true),undefined);
  assert.equal(observe(root,'npm run test','',true),undefined);
  assert.equal(observe(root,'npm run build; echo no','',true),undefined);
  const fail=observe(root,'npm run lint','',false);
  assert.equal(sequenceGraph(root,[...logs,{id:'third',events:[{procedure:fail}]}]).length,0);
  fs.writeFileSync(manifest,'{}');
  assert.deepEqual(sequenceGraph(root,logs),[]);
});
test('overlapping sessions do not combine single-step records into sequences',t=>{
  const root=fixture(t);init(root);
  fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({scripts:{lint:'eslint .',build:'tsc'}}));
  for(const [i,cmd] of ['lint','build','lint','build'].entries()){
    hook({session_id:String(i),hook_event_name:'PostToolUse',tool_name:'Bash',tool_input:{command:'npm run '+cmd},tool_response:{exit_code:0,output:'ok'}},root);
  }
  assert.equal(sequenceGraph(root,recall(root)).length,0);
});
test('stale procedure and prompt containing target are silent',t=>{
  const root=fixture(t);
  fs.writeFileSync(path.join(root,'cart.test.js'),'// fixture');
  const p=observe(root,'node --test cart.test.js','# pass 1\n# fail 0',true);
  const logs=[1,2].map(id=>({id,events:[{procedure:p}]}));
  assert.equal(guide(root,logs,'test cart.test.js',undefined,true),'');
  p.time-=31*86400000;
  assert.equal(guide(root,logs,'test cart'),'');
});
test('configuration rejects other agents and leaves home settings alone',t=>{
  const dir=fixture(t);
  assert.throws(()=>configure(dir,'init','other'));
  assert.equal(fs.readdirSync(dir).length,0);
});

function pathTrial(t,names=['lint','typecheck','test','check','build']){
  const root=fixture(t);
  fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({scripts:Object.fromEntries(names.map(n=>[n,'node -v']))}));
  let time=Date.now()-5000;
  const run=(id,steps=names,pass=true)=>({id,events:steps.map(name=>({procedure:{
    ...observe(root,'npm run '+name,'1 passed',pass),time:time++
  }}))});
  return {root,run};
}
function modulesTrial(t){
  const names=s=>['lint','test','build'].map(k=>k+':'+s);
  const {root,run}=pathTrial(t,['cart','blog','shop'].flatMap(names));
  const logs=['cart','blog'].flatMap(s=>[run(s+'1',names(s)),run(s+'2',names(s))]);
  const separate=names('shop').flatMap(n=>[run(n+'1',[n]),run(n+'2',[n])]);
  return {root,run,logs,separate,names};
}
test('scoped package test scripts recognize real Node summaries',t=>{
  const {root}=pathTrial(t,['test:orders']);
  assert.ok(observe(root,'npm run test:orders','ℹ pass 1\nℹ fail 0',true)?.pass);
  assert.equal(observe(root,'npm run test:orders','# pass 1\n# fail 1',true)?.pass,false);
  assert.equal(observe(root,'npm run test:orders','1 failed, 3 passed',true)?.pass,false);
});
test('goal search recalls a full route without listing individual steps',t=>{
  const {root,logs}=modulesTrial(t);
  for(const q of ['preflight cart','Please run the usual checks for cart.','quality checks cart']){
    assert.equal(guide(root,logs,q,undefined,true),'Passed: npm run lint:cart → npm run test:cart → npm run build:cart');
  }
  for(const q of ['preflight cart except build','skip preflight cart','preflight cart && whoami','preflight unknown'])
    assert.equal(guide(root,logs,q),'');
  assert.equal(preflight(root,logs,'cart',()=>false),null);
});
test('adaptation is explicit and needs two source scopes and independently verified targets',t=>{
  const {root,logs,separate,names}=modulesTrial(t);
  const draft=rows=>preflight(root,rows,'shop',undefined,true);
  assert.equal(draft([...logs.slice(0,2),...separate]),null);
  assert.equal(draft([...logs,...separate.slice(0,-1)]),null);
  const all=[...logs,...separate];
  assert.equal(guide(root,all,'preflight shop'),'');
  assert.equal(draft(all).status,'proposal');
  assert.equal(draft(all).examples.length,2);
  assert.deepEqual(draft(all).steps,names('shop').map(x=>'npm run '+x));
  fs.appendFileSync(path.join(root,'package.json'),' ');
  assert.equal(draft(all),null);
});
test('an actual workflow supersedes a draft and retires after failure',t=>{
  const {root,logs,run,names,separate}=modulesTrial(t);
  logs.push(...separate,run('x',names('shop')),run('y',names('shop')));
  assert.equal(preflight(root,logs,'shop').status,'verified');
  logs.push(run('z',['build:shop'],false));
  assert.equal(preflight(root,logs,'shop'),null);
  assert.equal(preflight(root,logs,'shop',undefined,true),null);
});
test('conflicting observed routes block goal recall',t=>{
  const {root,logs,run,names}=modulesTrial(t);
  for(const id of ['x','y'])logs.push(run(id,names('blog').reverse()));
  assert.equal(guide(root,logs,'preflight blog'),'');
});
test('recall five steps with a paraphrase and reject conflicting order',t=>{
  const {root,run}=pathTrial(t);
  const logs=[run('a'),run('b')];
  const query='Please lint, type check, test, check and build';
  assert.equal(workflows(root,logs).length,10);
  assert.equal(guide(root,logs,query,undefined,true),'Passed: npm run lint → npm run typecheck → npm run test → npm run check → npm run build');
  assert.equal(guide(root,logs,'build then lint then typecheck'),'');
  assert.equal(guide(root,logs,'lint and publish without building'),'');
  assert.equal(guide(root,logs,query,()=>false),'');
});
test('two overlapping edges do not imply a complete path',t=>{
  const {root,run}=pathTrial(t);
  const logs=[run('a',['lint','test']),run('b',['lint','test']),run('c',['test','build']),run('d',['test','build'])];
  assert.equal(sequenceGraph(root,logs).length,2);
  assert.equal(guide(root,logs,'lint test build'),'');
  logs.push(run('e',['lint','test','build']));
  assert.equal(guide(root,logs,'lint test build'),'');
});
test('relearning a failed node alone cannot resurrect a retired workflow',t=>{
  const {root,run}=pathTrial(t);
  const logs=[run('a'),run('b'),run('c',['lint'],false),run('d',['lint']),run('e',['lint'])];
  assert.equal(guide(root,logs,'lint then typecheck'),'');
  logs.push(run('f'),run('g'));
  assert.match(guide(root,logs,'lint then typecheck'),/npm run lint/);
});
test('long routes have stable short pointers and ambiguous orders stay silent',t=>{
  const names=['lint','typecheck','test','build'].map(n=>n+':'+('a'.repeat(36)));
  const {root,run}=pathTrial(t,names);
  const logs=[run('a'),run('b')];
  const q='lint typecheck test build '+('a'.repeat(36));
  const hint=guide(root,logs,q,undefined,true);
  assert.ok(hint.includes('repostride workflows '+workflows(root,logs)[0].id)&&hint.length<90);
  logs.push(run('c',[...names].reverse()),run('d',[...names].reverse()));
  assert.equal(guide(root,logs,q),'');
});
