import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {capture,decision,library,lookup,graph,budget,selectProcedure,semanticRecords} from '../src/library.mjs';
import {observe} from '../src/procedures.mjs';
import {assist,fitPlan,plan} from '../src/planner.mjs';
import {fuse,choose} from '../src/fusion.mjs';

function demo(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'repostride-five-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const put=(name,text)=>fs.writeFileSync(path.join(root,name+'.js'),text);
  function train(module,body='//fixture'){
    put(module,body);put(module+'.test','//test');
    for(const i of [1,2]){
      const row={session_id:module+i,turn_id:'first'};
      capture(root,{...row,tool_name:'Edit',tool_input:{file_path:module+'.js'}},null,true);
      capture(root,row,observe(root,'node --test '+module+'.test.js','# pass 1\n# fail 0',true),true);
    }
    return library(root).find(r=>r.writes.includes(module+'.js')).id;
  }
  return {root,train,put};
}
const sem=(id,score)=>({id,score,match:'semantic'});
test('equal rank is independent of insertion order and uncertain votes abstain',()=>{
  const a={id:'a',lexical:5,similarity:.8},b={id:'b',lexical:5,similarity:.78};
  for(const pair of [[a,b],[b,a]]){
    const rows=fuse(pair);
    assert.equal(choose(rows).best,undefined);
    assert.equal(a.ranks.lexical,1);assert.equal(b.ranks.lexical,1);
  }
});
test('semantic signal breaks lexical ties and the cost gate still applies',t=>{
  const {root,train}=demo(t);
  const a=train('portal-one'),b=train('portal-two');
  const q='Fix portal missing card';
  assert.equal(decision(root,q).ctx,undefined);
  const result=decision(root,q,undefined,[sem(a,.6),sem(b,.88)]);
  assert.equal(result.id,b);
  assert.deepEqual(result.ranks,{lexical:1,semantic:1});
  assert.match(result.ctx,/portal-two/);
  assert.equal(decision(root,q,undefined,[sem(a,.6),sem(b,.74)]).ctx,undefined);
  budget(root,2);
  assert.equal(decision(root,q,undefined,[sem(a,.6),sem(b,.88)]).ctx,undefined);
});
test('exact path is authoritative, unknown paths cannot fall through to a different file',t=>{
  const {root,train,put}=demo(t);
  const a=train('portal-one'),b=train('portal-two');
  const q='Repair ./portal-one.js';
  assert.equal(selectProcedure(root,q,undefined,[sem(b,.92)]).best.id,a);
  assert.equal(lookup(root,'node --test portal-one.test.js')[0].ranks.exact,1);
  put('portal-one','// changed');
  assert.equal(decision(root,q).ctx,undefined);
  assert.equal(decision(root,'Fix portal missing card',undefined,[sem(a,.9),sem(b,.5)]).ctx,undefined);
  assert.equal(decision(root,'Fix portal-unknown.js').ctx,undefined);
});
test('conflicting strong votes suppress a hint',t=>{
  const {root,train}=demo(t);
  train('invoice');const id=train('shipping');
  assert.equal(decision(root,'Fix invoice',undefined,[sem(id,.95)]).ctx,undefined);
});
test('rare project vocabulary weighs more than an equally long common match',t=>{
  const {root,train}=demo(t);
  for(const k of ['portal-one','portal-two','portal-three','ledger'])train(k);
  assert.equal(lookup(root,'portal ledger')[0].writes[0],'ledger.js');
});
test('shared prefixes are only removed from a sufficiently detailed embedding query',t=>{
  const {root,train}=demo(t);
  for(const n of ['one','two','three'])train('portal-'+n);
  assert.equal(semanticRecords(root,'Fix portal rejected cards').query,'Fix rejected cards');
  assert.equal(semanticRecords(root,'Fix portal').query,'Fix portal');
});
test('imported file yields a read-only dependency and graph stops on drift',async t=>{
  const {root,train,put}=demo(t);
  train('payment');train('invoice',"import './payment.js';");
  const p=plan(root,'Fix invoice');
  assert.deepEqual(p.stages.map(s=>s.role),['dependency','target']);
  assert.equal(p.stages[0].steps[0].action,'read');
  const r=await assist(root,'Fix invoice',true);
  assert.match(r.ctx,/read payment/);
  assert.doesNotMatch(r.ctx,/edit payment/);
  put('payment','// modified');
  assert.equal((await assist(root,'Fix invoice',true)).ctx,undefined);
});
test('widely read helpers do not pollute the graph',()=>{
  const items=Array.from({length:5},(_,i)=>({state:'ready',id:String(i),reads:i?['common']:[],writes:i?[]:['common']}));
  assert.equal(graph(items.slice(0,4)).length,3);
  assert.equal(graph(items).length,0);
});
test('composed suggestions keep every test or stay silent and report missing parts',async t=>{
  const {root,train}=demo(t);
  train('shipping');train('payment');
  const task='Fix postage then repair billing';
  const r=await assist(root,task);
  assert.match(r.ctx,/shipping\.test\.js/);
  assert.match(r.ctx,/payment\.test\.js/);
  const p=plan(root,task);
  assert.equal(fitPlan(p,3).ctx,undefined);
  const gap=await assist(root,task+' then repair unknown');
  assert.equal(gap.gaps[0].part,3);
  assert.equal(gap.ctx,undefined);
  budget(root,0);
  assert.equal((await assist(root,task)).ctx,undefined);
});
test('CLI hook receives a complete plan and suppresses repeat delivery',t=>{
  const {root,train}=demo(t);
  train('shipping');train('payment');
  const cli=fileURLToPath(new URL('../bin/repostride.mjs',import.meta.url));
  const ask=()=>JSON.parse(spawnSync(process.execPath,[cli,'hook','codex'],{cwd:root,encoding:'utf8',
    input:JSON.stringify({hook_event_name:'UserPromptSubmit',session_id:'x',prompt:'Fix postage then update payment'})}).stdout);
  assert.match(ask().hookSpecificOutput.additionalContext,/shipping\.test\.js[\s\S]+payment\.test\.js/);
  assert.deepEqual(ask(),{});
});
