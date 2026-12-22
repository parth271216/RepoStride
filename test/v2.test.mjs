import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {init,hook} from '../src/engine.mjs';
import {library,graph,chain,lookup,decision,edit,stats,config,prune} from '../src/library.mjs';
import {observe,valid,normalize} from '../src/procedures.mjs';
import {dashboard} from '../src/dashboard.mjs';
import {configure,verify} from '../src/setup.mjs';
import {reuse} from '../src/reuse.mjs';
import {recorder} from '../src/codex.mjs';

test('Codex stream requires two sessions, a completed edit and a standalone passing test',t=>{
  const {root,put}=fixture(t);
  put('payment.test.cjs','// test');
  const send=recorder(root);
  const emit=item=>send({type:'item.completed',item});
  function train(id,command,exit_code=0){
    send({type:'thread.started',thread_id:id});
    send({type:'turn.started'});
    emit({type:'file_change',status:'completed',changes:[{path:path.join(root,'payment.js'),kind:'update'}]});
    emit({type:'command_execution',command,exit_code,aggregated_output:exit_code?'# fail 1':'# pass 1\n# fail 0'});
    send({type:'turn.completed'});
  }
  const cmd='node --test payment.test.cjs';
  train('combined',cmd+'; echo ok');
  train('first',cmd);
  train('first',cmd);
  assert.equal(library(root)[0].support,1);
  train('second',cmd);
  assert.match(decision(root,'fix checkout').ctx,/payment.test.cjs/);
  assert.match(decision(root,'Fix checkout. Use apply_patch on the implementation only.').ctx,/payment.test.cjs/);
  assert.equal(decision(root,'Fix checkout. Only explain the implementation.').ctx,undefined);
  assert.equal(decision(root,'fix shipping').ctx,undefined);
  train('failed',cmd,1);
  assert.equal(decision(root,'fix checkout').ctx,undefined);
});
const bin=fileURLToPath(new URL('../bin/repostride.mjs',import.meta.url));
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'repostride lab '));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const db=init(root);
  const put=(f,data)=>fs.writeFileSync(path.join(root,f),data);
  for(const f of ['cart.js','payment.js','invoice.js','check.test.cjs','test_payment.py'])put(f,'// PRIVATE_SOURCE');
  function fire(session_id,tool_name,tool_input,tool_response={exit_code:0,output:'ok'},client='codex'){
    return hook({session_id,hook_event_name:'PostToolUse',tool_name,tool_input,tool_response},root,client);
  }
  const ask=(session_id,prompt)=>hook({session_id,prompt,hook_event_name:'UserPromptSubmit'},root);
  const check=(s,pass=true)=>fire(s,'Bash',{command:'node --test check.test.cjs'},
    {exit_code:pass?0:1,output:pass?'# pass 1\n# fail 0':'# fail 1'});
  function train(id,input='cart.js',output='payment.js'){
    ask(id,'PRIVATE_PROMPT');
    fire(id,'Read',{file_path:input},{data:'PRIVATE_DATA'},'claude');
    fire(id,'apply_patch',{command:'*** Begin Patch\n*** Update File: '+output+'\n@@\n+PRIVATE_CONTENT\n*** End Patch'},'done');
    check(id);
  }
  const run=args=>spawnSync(process.execPath,[bin,...args],{cwd:root,encoding:'utf8',timeout:15000});
  return {root,db,put,fire,ask,check,train,run};
}
test('separate session evidence, prompt aliases and once-only hints',t=>{
  const {root,ask,train,db}=fixture(t);
  train('a');train('a');
  assert.equal(library(root)[0].state,'learning');
  train('b');
  assert.equal(library(root)[0].state,'ready');
  assert.equal(lookup(root,'checkout')[0].match,'concept');
  const prompt='Repair the checkout';
  assert.match(ask('new',prompt).hookSpecificOutput.additionalContext,/payment.js/);
  assert.deepEqual(ask('new',prompt),{});
  assert.deepEqual(ask('new2','Do not fix checkout'),{});
  for(const f of fs.readdirSync(db))assert.doesNotMatch(fs.readFileSync(path.join(db,f),'utf8'),/PRIVATE_/);
  assert.equal(stats(root)[0].hints,1);
  assert.ok(stats(root)[0].estimatedNetTokens<0);
});
test('launcher remembers an ordered investigation, matches project vocabulary and checks direct imports',t=>{
  const {root,db,put,run}=fixture(t);
  put('payment.js',"const rates = require('./rates');");
  put('rates.js','module.exports=1');
  put('payment.test.cjs','// test');
  for(const id of ['one','two']){
    const send=recorder(root,'Repair lantern migration schedules');
    send({type:'thread.started',thread_id:id});
    send({type:'turn.started'});
    const item=data=>send({type:'item.completed',item:data});
    item({type:'command_execution',command:'Get-Content cart.js',exit_code:0});
    item({type:'file_change',status:'completed',changes:[{kind:'update',path:'payment.js'}]});
    item({type:'command_execution',command:'node --test payment.test.cjs',exit_code:0,aggregated_output:'# pass 1\n# fail 0'});
    send({type:'turn.completed'});
  }
  const match=decision(root,'Investigate migration of lantern');
  assert.equal(match.match,'history');
  assert.match(match.ctx,/read cart.js → edit payment.js → node --test payment.test.cjs/);
  assert.equal(decision(root,'Investigate lantern').ctx,undefined);
  assert.equal(decision(root,'Fix unrelated').ctx,undefined);
  assert.deepEqual(library(root)[0].dependencies,['rates.js']);
  const next=JSON.parse(run(['paths','read:cart.js']).stdout);
  assert.equal(next[0].value,'payment.js');
  for(const f of fs.readdirSync(db))assert.doesNotMatch(fs.readFileSync(path.join(db,f),'utf8'),/lantern|migration/);
  put('rates.js','module.exports=2');
  assert.equal(library(root)[0].state,'changed');
  assert.equal(decision(root,'fix payment').ctx,undefined);
});
test('show only observed alternatives and reject an unknown prefix',t=>{
  const {train,run}=fixture(t);
  for(const id of ['one','two'])train(id,'cart.js','payment.js');
  for(const id of ['three','four'])train(id,'cart.js','invoice.js');
  const next=prefix=>JSON.parse(run(['paths',...prefix]).stdout);
  assert.deepEqual(next(['read:cart.js']).map(x=>x.value).sort(),['invoice.js','payment.js']);
  assert.deepEqual(next(['read:cart.js','edit:unknown.js']),[]);
});
test('a repeated failed check followed by a successful repair is scoped to the request',t=>{
  const {root,ask,fire,check,put}=fixture(t);
  put('old.test.cjs','// test');
  for(const id of ['a','b']){
    ask(id,'Fix payment');
    fire(id,'Bash',{command:'node --test old.test.cjs'},{exit_code:1,output:'# fail 1'});
    fire(id,'Read',{file_path:'cart.js'},{},'claude');
    fire(id,'Edit',{file_path:'payment.js'},{},'claude');
    check(id);
  }
  assert.equal(library(root)[0].recovery.support,2);
  assert.match(decision(root,'fix checkout').ctx,/failure of node --test old.test.cjs/);
  put('old.test.cjs','// changed');
  assert.equal(library(root)[0].recovery,undefined);
});
test('multiword requests match sign-in but exclusions stay silent',t=>{
  const {root,put,train}=fixture(t);
  put('auth.js','// auth');
  for(const id of ['a','b'])train(id,'cart.js','auth.js');
  assert.match(decision(root,'Fix users unable to sign in').ctx,/auth.js/);
  assert.equal(decision(root,'Do not fix sign-in').ctx,undefined);
});
test('failed retests suspend recall while preserving repeated recovery evidence',t=>{
  const {root,ask,fire,check,train}=fixture(t);
  for(const id of ['first','second']){
    ask(id,'Fix payment');
    check(id,false);
    fire(id,'Read',{file_path:'cart.js'},{},'claude');
    fire(id,'Edit',{file_path:'payment.js'},{},'claude');
    check(id);
  }
  assert.equal(library(root)[0].state,'learning');
  train('third');
  assert.equal(library(root)[0].recovery.support,2);
  assert.equal(library(root)[0].state,'ready');
  check('third',false);
  assert.equal(decision(root,'fix payment').ctx,undefined);
});
test('a dependency chain is ordered and review-only',t=>{
  const {root,train}=fixture(t);
  for(const s of ['a','b'])train(s);
  for(const s of ['c','d'])train(s,'payment.js','invoice.js');
  const a=library(root),links=graph(a);
  assert.equal(links.length,1);assert.equal(links[0].file,'payment.js');
  const p=chain(a,links[0].to);
  assert.equal(p.status,'review only');
  assert.deepEqual(p.ordered.map(v=>v.id),[links[0].from,links[0].to]);
  assert.equal(decision(root,'fix payment').ctx,undefined);
});
test('unresolved cycles and competing producers stop composition',()=>{
  const step=(id,input,output)=>({id,reads:[input],writes:[output],state:'ready'});
  const a=step('a','x','y'),b=step('b','y','x');
  assert.throws(()=>chain([a,b],'a'),/Cyclic/);
  assert.throws(()=>chain([a,b,step('c','z','y')],'b'),/Multiple/);
});
test('a secondary workflow stays searchable without prompting an edit for its input',t=>{
  const {root,train,ask,run}=fixture(t);
  for(const session of ['first','second']) train(session,'payment.js','invoice.js');
  const [candidate]=lookup(root,'checkout');
  assert.equal(candidate.inputOnly,true);
  assert.equal(decision(root,'Fix checkout').ctx,undefined);
  assert.deepEqual(ask('prompt','Fix payment and run the tests'),{});
  assert.match(run(['decide','Fix checkout']).stdout,/input matched/);
  assert.match(decision(root,'Fix receipt').ctx,/edit invoice.js/);
  edit(root,candidate.id,'label','merchant');
  assert.match(decision(root,'Fix merchant').ctx,/edit invoice.js/);
});
test('a named check plus an edit outranks an incidental read, including a paraphrase',t=>{
  const {root,ask,fire,put,train}=fixture(t);
  put('payment.test.cjs','// test');
  for(const s of ['a','b']){
    ask(s,'work');
    fire(s,'Edit',{file_path:'payment.js'},{},'claude');
    fire(s,'Bash',{command:'node --test payment.test.cjs'},{exit_code:0,output:'# pass 1\n# fail 0'});
  }
  for(const s of ['c','d'])train(s,'payment.js','invoice.js');
  assert.match(decision(root,'troubleshoot billing').ctx,/payment\.test\.cjs/);
  assert.match(decision(root,'fix payment').ctx,/payment\.test\.cjs/);
  assert.equal(decision(root,'do not fix billing').ctx,undefined);
});
test('verification distinguishes settings from current hook evidence',t=>{
  const {root,run}=fixture(t);
  configure(root,'init','codex');
  const time=Date.now()+1000,stamp=new Date(time).toISOString();
  const events={codex:{UserPromptSubmit:stamp}};
  assert.match(run(['verify']).stdout,/waiting for prompt and tool/);
  assert.match(verify(root,events,time),/waiting for a tool/);
  events.codex.PostToolUse=stamp;
  assert.match(verify(root,events,time),/Received prompt and tool/);
  assert.doesNotMatch(verify(root,events,time+86400001),/Received/);
  assert.doesNotMatch(verify(root,events,time-1),/Received/);
  configure(root,'disconnect','both');
  assert.doesNotMatch(verify(root,events,time),/Received/);
});
test('dense references use visible lines, leave failures and small matches alone',()=>{
  const data=Array.from({length:5},(_,i)=>i+' '+'.'.repeat(48)+'\n').join('');
  const h=[],send=(s,ok=true)=>reuse(h,s,ok,s,true);
  assert.equal(send(data).hit,false);
  assert.equal(send(data,false).hit,false);
  assert.match(send(data).text,/identical stdout to 2 wrapped/);
  const partial=send('changed\n'+data);
  assert.match(partial.text,/^changed\n\[RepoStride: unchanged lines 1–5 from 3 wrapped/);
  assert.equal(send('small').hit,false);
  assert.equal(send('small').hit,false);
  const normal=[];
  reuse(normal,data,true);
  assert.equal(reuse(normal,data,true).hit,false);
});
test('dense CLI requires a session and preserves exit codes',t=>{
  const {run}=fixture(t);
  const args=['run','--session','one','--dense','--',process.execPath,'-e','console.log("a".repeat(250))'];
  assert.equal(run(args).stdout.trim().length,250);
  assert.match(run(args).stdout,/identical stdout/);
  assert.equal(run([...args.slice(0,-1),'process.exit(3)']).status,3);
  assert.notEqual(run(['run','--dense','--',process.execPath,'-v']).status,0);
});
test('focused rereads require a unique visible name and otherwise refresh the full baseline',t=>{
  const {run,put}=fixture(t);
  const write=(value,ref='')=>put('limits.js',Array.from({length:32},(_,k)=>
    'const limit'+k+' = '+(k===15?value:k)+';\n').join('')+ref);
  const read=name=>run(['changes','--focus',name,'--session','case1','limits.js']);
  write(1);
  assert.match(read('limit15').stdout,/^\[Full/);
  write(2);
  assert.match(read('limit15').stdout,/^\[Changes[\s\S]*limit15 = 2/);
  assert.match(read('limit1').stdout,/^\[Full[\s\S]*limit1 = 1;/);
  assert.match(read('limit1').stdout,/^\[Full/);
  write(3,'console.log(limit15);\n');
  assert.match(read('limit15').stdout,/^\[Full/);
  write(4);
  assert.match(read('Changes').stdout,/^\[Full/);
  assert.notEqual(read('.*').status,0);
});
test('correction, labels, muting and deletion',t=>{
  const {root,put,train,check}=fixture(t);
  train('a');train('b');
  const [{id}]=library(root);
  edit(root,id,'label','stripe');
  assert.equal(lookup(root,'stripe')[0].id,id);
  assert.throws(()=>edit(root,id,'label','<bad>'));
  edit(root,id,'mute');assert.equal(lookup(root,'stripe').length,0);
  edit(root,id,'enable');
  put('cart.js','other');assert.equal(library(root)[0].state,'changed');
  check('z',false);assert.equal(library(root)[0].state,'failed');
  train('c');assert.equal(library(root)[0].state,'learning');
  train('d');assert.equal(library(root)[0].state,'ready');
  edit(root,id,'delete');assert.deepEqual(library(root),[]);
});
test('explicit local vectors improve manual search but cannot trigger an automatic hint alone',t=>{
  const {root,train,db}=fixture(t);train('a');train('b');
  fs.writeFileSync(path.join(db,'vectors.json'),JSON.stringify({wallet:[1,0],payment:[.98,.02]}));
  assert.equal(lookup(root,'wallet')[0].match,'vector');
  assert.equal(decision(root,'fix wallet').ctx,undefined);
});
test('an editor action in another request cannot bind to the next check',t=>{
  const {root,ask,fire,check}=fixture(t);
  ask('a','edit');fire('a','Edit',{file_path:'payment.js'});ask('a','new task');check('a');
  assert.deepEqual(library(root),[]);
});
test('simple pytest flags, selectors and root changes keep target evidence',t=>{
  const {root}=fixture(t);
  const cmd='python -m pytest -q test_payment.py::TestOne::test_calc --tb=short';
  assert.equal(observe(root,'cd "'+root+'" && '+cmd,'3 passed in 0.02s',true).command,cmd);
  for(const bad of ['cd .. && '+cmd,cmd+' | head',cmd+'; true',cmd+' && true',cmd+' > output'])
    assert.equal(valid(normalize(bad,root)),false);
  assert.equal(observe(root,cmd,'0 passed in 0.01s',true),undefined);
});
test('Django evidence requires the runner, a local target and a clean summary',t=>{
  const {root,put}=fixture(t);
  const cmd='python tests/runtests.py payments.tests.Price.test_round -v 2 --parallel 1';
  const output='Ran 2 tests in 0.142s\n\nOK\n';
  fs.mkdirSync(path.join(root,'tests/payments'),{recursive:true});
  put('tests/runtests.py','pass');
  assert.equal(observe(root,cmd,output,true),undefined);
  put('tests/payments/tests.py','pass');
  assert.equal(observe(root,cmd,output,true).pass,true);
  assert.equal(observe(root,cmd,output.replace('OK','FAILED'),true),undefined);
  assert.equal(observe(root,cmd+' | tail',output,true),undefined);
});
test('output optimization requires explicit opt-in and a supported successful Claude result',t=>{
  const {root,ask,fire,put}=fixture(t);
  const body=Array.from({length:80},(_,i)=>'console.log("example '+i+'");\n').join('');
  put('cart.js',body);
  const read=(client='claude',stdout=body,stderr='')=>fire('dev','Bash',{command:'cat cart.js'},
    {stdout,stderr,isImage:false,interrupted:false},client);
  const now=Date.now();
  t.mock.method(Date,'now',()=>now);
  ask('dev','read cart');
  assert.deepEqual(read(),{});assert.deepEqual(read(),{});
  config(root,'on');
  assert.deepEqual(read(),{});
  const patch=read().hookSpecificOutput.updatedToolOutput;
  assert.match(patch.stdout,/Matches full/);
  assert.equal(patch.stderr,'');
  assert.deepEqual(read('codex'),{});
  assert.deepEqual(read('claude',body,'warning'),{});
  assert.deepEqual(read('claude',body+'!'),{});
  const next=body.replace('example 20','example twenty');
  put('cart.js',next);
  assert.match(read('claude',next).hookSpecificOutput.updatedToolOutput.stdout,/example twenty/);
  hook({hook_event_name:'PreCompact',session_id:'dev'},root);
  assert.deepEqual(read('claude',next),{});
  config(root,'off');
  assert.deepEqual(read('claude',next),{});
});
test('cleanup keeps backups and imported records',t=>{
  const {root,db,train}=fixture(t);train('a');
  const backup=path.join(db,'keep.backup'),imported=path.join(db,'f'.repeat(64)+'.json');
  fs.writeFileSync(backup,'backup');fs.writeFileSync(imported,'{}');
  const when=Date.now()+32*86400000;
  const {count}=prune(root,false,when);
  assert.ok(count>0);assert.equal(prune(root,true,when).count,count);
  assert.ok(fs.existsSync(backup));assert.ok(fs.existsSync(imported));
  assert.equal(library(root).length,0);
});
test('reports escape labels, CLI shows real data and refuses overwrite',t=>{
  const {root,train,run}=fixture(t);train('a');train('b');
  const items=library(root);items[0].label='<tag>';
  assert.doesNotMatch(dashboard(items,[],[],false),/<tag>/);
  assert.equal(run(['dashboard','local.html']).status,0);
  assert.equal(run(['dashboard','local.html']).status,2);
  assert.equal(JSON.parse(run(['memory']).stdout)[0].state,'ready');
  assert.ok(fs.readFileSync(path.join(root,'local.html'),'utf8').includes('payment.js'));
});
test('bundled npm wrapper works across platforms',t=>{
  const {run}=fixture(t);
  if(process.platform==='win32'&&!fs.existsSync(path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js')))return t.skip();
  const r=run(['run','--','npm','--version']);
  assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/\d+\.\d+/);
});
