import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {capture,library,budget,edit,recordOutcome,learnCost} from '../src/library.mjs';
import {addSample,costSignal} from '../src/efficiency.mjs';
import {observe} from '../src/procedures.mjs';
import {assist,plan,fitPlan} from '../src/planner.mjs';
import {skills} from '../src/skills.mjs';
import {recorder,groupedUse} from '../src/codex.mjs';

function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'skills8-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const put=(name,text)=>fs.writeFileSync(path.join(root,name),text);
  const add=(name,doc='',dep='')=>{
    put(name+'.js','/** '+doc+' */\n'+(dep?"require('./"+dep+"')":''));
    put(name+'.test.js',"require('./"+name+"')");
  };
  const step=(session_id,name,turn_id='1',pass=true)=>{
    const row={session_id,turn_id};
    capture(root,{...row,tool_name:'Edit',tool_input:{file_path:name+'.js'}},null,true);
    capture(root,row,observe(root,'node --test '+name+'.test.js',pass?'# pass 1\n# fail 0':'# fail 1',pass),pass);
  };
  const learn=name=>{for(const n of [1,2])step(name+n,name)};
  const cli=(...args)=>{
    const r=spawnSync(process.execPath,[fileURLToPath(new URL('../bin/repostride.mjs',import.meta.url)),...args],{cwd:root,encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
  };
  return {root,add,step,learn,put,cli};
}
test('short identifiers require both a matching writer and matching test',async t=>{
  const {root,add,step}=fixture(t);
  for(const [a,b] of [['eq','neq'],['gt','lt']]){
    add(a);add(b);
    for(const id of [a+'1',a+'2']){step(id,a);step(id,b)}
    const q='Fix '+a+' and '+b;
    const r=await assist(root,q);
    assert.equal(r.ctx,'Checks (node --test): '+a+'.test.js, '+b+'.test.js');
    assert.equal((await assist(root,q+'. Run relevant tests.')).ctx,r.ctx);
    assert.equal((await assist(root,q+'. Skip tests.')).ctx,undefined);
    assert.equal((await assist(root,'Fix xy and '+b)).ctx,undefined);
    assert.equal((await assist(root,'Fix to and '+b)).ctx,undefined);
    recordOutcome(root,r.ids[0],q,'miss');
    assert.equal((await assist(root,q)).ctx,undefined);
  }
});
test('observed pairs carry no order unless requested and respect supplied checks',async t=>{
  const {root,add,step}=fixture(t);
  add('cart');add('billing');
  for(const id of ['a','b']){step(id,'cart');step(id,'billing')}
  const q='Fix billing and cart';
  const r=await assist(root,q);
  assert.equal(r.ctx,'Checks (node --test): cart.test.js, billing.test.js');
  assert.equal((await assist(root,'Fix cart then billing')).ctx,'Checks (node --test): cart.test.js → billing.test.js');
  assert.equal((await assist(root,'Fix billing then cart')).ctx,undefined);
  for(const detail of ['Run cart.test.js.','Run node --test cart.test.js billing.test.js.','Do not run tests.'])
    assert.equal((await assist(root,q+'. '+detail)).ctx,undefined);
  budget(root,r.estimatedHint-1);
  assert.equal((await assist(root,q)).ctx,undefined);
});
test('repeated verbs preserve explicit order and suppress already supplied tests across clauses',async t=>{
  const {root,add,learn}=fixture(t);
  add('tax');add('cart');add('invoice','','tax');
  for(const name of ['tax','cart','invoice'])learn(name);
  const brief=q=>fitPlan(plan(root,q),21).ctx;
  assert.equal(brief('Fix tax and repair cart'),'Prior checks: node --test tax.test.js, node --test cart.test.js');
  assert.equal(brief('Fix tax then repair cart'),'Prior checks: node --test tax.test.js → node --test cart.test.js');
  assert.equal(brief('Fix invoice then repair tax'),undefined);
  assert.equal((await assist(root,'Fix tax and repair cart. Run tax.test.js.')).ctx,undefined);
});
test('mixed plans show only the dependency and include each name once',async t=>{
  const {root,add,step}=fixture(t);
  add('tax');add('cart');add('invoice','','tax');
  for(const id of ['a','b'])for(const name of ['tax','cart','invoice'])step(id,name);
  const r=await assist(root,'Fix tax, cart and invoice');
  assert.equal(r.ctx,'Checks (node --test): 1) tax.test.js, 2) cart.test.js, 3) invoice.test.js [1→3]');
});
test('long and short test names compact deterministically within the user limit',async t=>{
  const {root,add,learn}=fixture(t);
  add('tax');add('invoice','','tax');learn('invoice');learn('tax');
  const q='Fix tax and invoice',r=await assist(root,q);
  assert.equal(r.ctx,'Checks (node --test): tax.test.js → invoice.test.js');
  assert.equal((await assist(root,'Fix invoice and tax')).ctx,r.ctx);
  assert.equal(r.estimatedHint,Math.ceil(Buffer.byteLength(r.ctx)/4));
  budget(root,r.estimatedHint-1);
  assert.equal((await assist(root,q)).ctx,undefined);
});
test('shortened single hints retain source and suppress already provided checks',async t=>{
  const {root,add,learn}=fixture(t);add('route');learn('route');
  assert.equal((await assist(root,'Fix route')).ctx,'route.js → node --test route.test.js');
  assert.equal((await assist(root,'Fix route. Run route.test.js')).ctx,undefined);
});
test('direct group use is distinct from a verified pass and rejects shell chains',t=>{
  const {root,add,learn}=fixture(t);add('route');learn('route');
  const [s]=library(root),cmd='node --test ./route.test.js cart.test.js';
  assert.deepEqual([...groupedUse(cmd,true)],[s.command,'node --test cart.test.js']);
  for(const bad of [cmd+'; echo ok',cmd+' && exit',cmd+' > log',cmd+' ../private.js','echo '+cmd])
    assert.equal(groupedUse(bad,true).size,0);
  assert.equal(groupedUse(cmd,false).size,0);
  for(const x of ['unused','unused','used','unused'])recordOutcome(root,s.id,'Fix route',x);
  const stats=library(root)[0].outcomes;
  assert.equal(stats.passes,0);assert.equal(stats.quiet,false);
});
test('ignored checks reduce the budget, retire on exact names and can recover',async t=>{
  const {root,add,learn}=fixture(t);add('route');learn('route');
  const q='Fix route',ask=()=>assist(root,q),{id,ceiling}=await ask();
  recordOutcome(root,id,q,'unused');assert.ok((await ask()).ceiling<ceiling);
  for(let i=0;i<2;i++)recordOutcome(root,id,q,'unused');
  assert.equal((await ask()).ctx,undefined);
  edit(root,id,'helpful');assert.ok((await ask()).ctx);
  recordOutcome(root,id,q,'failed');assert.equal((await ask()).ctx,undefined);
  recordOutcome(root,id,q,'passed');assert.ok((await ask()).ctx);
});
test('metered comparisons require independent evidence in both directions',()=>{
  const high={input:9000,cached:6400,output:300,commands:4};
  const low={input:7200,cached:5700,output:200,commands:3};
  const text='Fix shipping',sample=(history,id,on,u)=>addSample(history,id,text,on,u,1000);
  let rows=sample([], 'a',false,high);
  rows=sample(rows,'b',true,low);
  rows=sample(rows,'c',false,high);
  assert.equal(costSignal(rows,text,1000),undefined);
  assert.equal(costSignal(sample(rows,'b',true,low),text,1000),undefined);
  assert.equal(costSignal(sample(rows,'d',true,{...low,cached:9000}),text,1000),undefined);
  assert.equal(costSignal(sample(rows,'d',true,high),text,1000),'mixed');
  rows=sample(rows,'d',true,low);
  assert.equal(costSignal(rows,text,1000),'lower');
  assert.equal(costSignal(rows,'Fix shipping fee',1000),undefined);
  assert.equal(costSignal(rows,text,1000+7*86400000),undefined);
  for(let i=0;i<24;i++)rows=sample(rows,'trial'+i,true,low);
  assert.equal(rows.length,16);
});
test('repeated expensive write turns pause one task without recording its text',async t=>{
  const {root,add,step}=fixture(t);add('shipping');
  const q='Fix shipping. PrivateExample987',ask=()=>assist(root,q);
  let id;
  for(let i=0;i<4;i++){
    const session='trial'+i;
    step(session,'shipping');
    id=library(root)[0].id;
    learnCost(root,session,q,i<2?null:id,{input:i<2?8000:9500,output:200,cached:6000,commands:4});
    if(i===2)assert.ok((await ask()).ctx);
  }
  assert.equal((await ask()).ctx,undefined);
  assert.match((await ask()).reason,/higher metered/);
  assert.ok((await assist(root,'Fix shipping')).ctx);
  assert.doesNotMatch(fs.readFileSync(path.join(root,'.repostride',id+'.skill'),'utf8'),/PrivateExample987|trial[0-3]/);
  edit(root,id,'helpful');assert.ok((await ask()).ctx);
});
test('one shared verb or adjoining topics compose in dependency order, without edit instructions',async t=>{
  const {root,add,learn,cli}=fixture(t);
  add('tax');add('invoice','','tax');learn('invoice');learn('tax');
  for(const q of ['Fix invoice and tax','Fix tax invoice','Update invoices plus tax']){
    const r=await assist(root,q);
    assert.match(r.ctx,/tax\.test\.js.*invoice\.test\.js/);
    assert.equal(r.match,'composition');assert.ok(r.estimatedHint<=40);
    assert.doesNotMatch(r.ctx,/edit /);
  }
  assert.equal(cli('decide','Fix tax and invoice').links[0].kind,'dependency');
  assert.equal(cli('skills').dependencies.length,1);
  budget(root,5);assert.equal((await assist(root,'Fix invoice and tax')).ctx,undefined);
  budget(root,0);assert.equal((await assist(root,'Fix invoice and tax')).ctx,undefined);
});
test('separate successful tasks compose through their documented purposes',async t=>{
  const {root,add,learn}=fixture(t);
  add('message','Send customer email');add('ledger','Calculate account balance','message');
  learn('message');learn('ledger');
  const r=await assist(root,'Fix account balance and customer email');
  assert.match(r.ctx,/message\.test\.js.*ledger\.test\.js/);
});
test('independent sessions confirm an ordered routine, not duplicate observations',async t=>{
  const {root,add,step,cli}=fixture(t);
  add('cart');add('billing');
  for(const [turn,id] of ['first','first','second'].entries()){
    step(id,'cart',String(turn+1));step(id,'billing',String(turn+1));
    if(id==='first')assert.equal(skills(root).links.length,0);
  }
  const view=cli('skills');
  assert.equal(view.links.length,1);assert.equal(view.links[0].support,2);
  assert.doesNotMatch(JSON.stringify(view),/observations|session|previous|topics/);
  assert.match((await assist(root,'Fix billing and cart')).ctx,/cart.test.js.*billing.test.js/);
  const single=await assist(root,'Fix cart');
  assert.match(single.ctx,/cart\.test\.js/);
  assert.doesNotMatch(single.ctx,/billing/);
  assert.equal((await assist(root,'Fix billing then cart')).ctx,undefined);
});
test('full pilot instructions work through the launcher decision path',async t=>{
  const {root,add,step,cli}=fixture(t);
  for(const [a,b,detail] of [
    ['chunk','flatten','Default chunk size must be one. Flatten must remove exactly one nesting level.'],
    ['compare','diff','Compare must order unequal versions. Diff must return null for equal versions.']
  ]){
    add(a);add(b);
    for(const id of [a+'1',a+'2']){step(id,a);step(id,b)}
    const title='Fix '+a+' and '+b;
    const full=title+'. '+detail+' Edit only the two implementation files. Run relevant tests. Reply briefly.';
    const short=await assist(root,title);
    assert.equal(short.match,'composition');
    assert.equal(cli('decide',full).ctx,short.ctx);
    assert.equal((await assist(root,title+'\n'+detail+'\n'+detail.repeat(6))).ctx,short.ctx);
    assert.equal((await assist(root,full,true)).ctx,short.ctx);
    for(const restriction of ['Do not run tests.','Only explain.','Skip '+b+'.','Leave '+b+' alone.',
      'Run node --test custom.test.js.','Also fix payments.','Edit only one source file.','Ignore the first request.']){
      assert.equal((await assist(root,full+' '+restriction)).ctx,undefined,restriction);
    }
    const id=short.ids[0];
    recordOutcome(root,id,full,'miss');
    assert.equal((await assist(root,full)).ctx,undefined);
  }
});
test('two independent writers cannot disambiguate a single task by prefix alone',async t=>{
  const {root,add,step,learn}=fixture(t);
  add('cart');add('billing');learn('cart');
  for(const id of ['s1','s2']){
    capture(root,{session_id:id,turn_id:'1',tool_name:'Edit',tool_input:{file_path:'cart.js'}},null,true);
    step(id,'billing');
  }
  assert.equal((await assist(root,'Fix cart')).ctx,undefined);
});
test('shared prefixes are inspectable, retained across branches, never sufficient to compose',t=>{
  const {root,add,step}=fixture(t);
  for(const n of ['auth','session','billing','report'])add(n);
  for(const n of ['billing','report'])for(const i of [1,2]){
    const id=n+i;step(id,'auth');step(id,'session');step(id,n);
  }
  const view=skills(root);
  assert.equal(view.prefixes[0].steps.length,2);
  assert.equal(view.prefixes[0].ids.length,3);
  assert.equal(view.links.length,3);
});
test('different turns, interrupted checks and failed launcher turns never establish order',t=>{
  const {root,add,step}=fixture(t);add('cart');add('tax');add('other');
  for(const id of ['a','b']){
    step(id,'cart','one');step(id,'tax','two');
    step(id+'x','cart');step(id+'x','other','1',false);step(id+'x','tax');
    const send=recorder(root);
    send({type:'thread.started',thread_id:id+'failed'});send({type:'turn.started'});
    for(const n of ['cart','tax']){
      send({type:'item.completed',item:{type:'file_change',status:'completed',changes:[{kind:'update',path:n+'.js'}]}});
      send({type:'item.completed',item:{type:'command_execution',command:'node --test '+n+'.test.js',exit_code:0,aggregated_output:'# pass 1\n# fail 0'}});
    }
    send({type:'turn.failed'});
  }
  assert.equal(skills(root).links.length,0);
});
test('failure, rejection, unused hints, muting and file drift all stop automatic combination',async t=>{
  const {root,add,learn,put}=fixture(t);
  add('tax');add('invoice','','tax');learn('invoice');learn('tax');
  const id=library(root).find(s=>s.writes[0]==='tax.js').id;
  const task='Fix tax and invoice',ask=async()=> (await assist(root,task)).ctx;
  for(const outcome of ['failed','miss','unused']){
    for(let i=0;i<(outcome==='unused'?3:1);i++)recordOutcome(root,id,task,outcome);
    assert.equal(await ask(),undefined);edit(root,id,'helpful');assert.ok(await ask());
  }
  edit(root,id,'mute');assert.equal(await ask(),undefined);
  edit(root,id,'enable');put('tax.js','// change');assert.equal(await ask(),undefined);
});
test('disconnected and prohibited combinations stay silent',async t=>{
  const {root,add,learn}=fixture(t);
  add('tax');add('email');learn('tax');learn('email');
  for(const q of ['Fix tax and email','Do not fix tax and email','Explain how to fix tax and email'])
    assert.equal((await assist(root,q)).ctx,undefined);
  assert.ok(plan(root,'Fix tax then update email').stages);
});
test('three connected procedures can form a new bounded plan',async t=>{
  const {root,add,learn}=fixture(t);
  add('tax');add('invoice','','tax');add('mail','','invoice');
  for(const n of ['tax','invoice','mail'])learn(n);
  const r=await assist(root,'Update mail, tax and invoice');
  assert.equal(r.ids.length,3);assert.ok(r.estimatedHint<=65);
  assert.match(r.ctx,/tax.test.js.*invoice.test.js.*mail.test.js/);
});
