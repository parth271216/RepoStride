import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {capture,budget,decision,edit,library,samples,semanticMode,annotate,learnedSamples} from '../src/library.mjs';
import {hook,init} from '../src/engine.mjs';
import {observe} from '../src/procedures.mjs';
import {plan,brief,template,adapt} from '../src/planner.mjs';
import {smartDecision} from '../src/semantic.mjs';
import {compare} from '../src/compare.mjs';

const cli=fileURLToPath(new URL('../bin/repostride.mjs',import.meta.url));
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'repostride4-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const db=init(root);
  const put=(name,content='// sample')=>fs.writeFileSync(path.join(root,name),content);
  for(const name of ['payment','invoice','shipping']){
    put(name+'.js');put(name+'.test.js');
  }
  function train(name,read){
    for(const n of [1,2]){
      const row={session_id:name+n,turn_id:'1'};
      if(read)capture(root,{...row,tool_name:'Read',tool_input:{file_path:read+'.js'}},null,true);
      capture(root,{...row,tool_name:'Edit',tool_input:{file_path:name+'.js'}},null,true);
      capture(root,row,observe(root,'node --test '+name+'.test.js','# pass 1\n# fail 0',true),true);
    }
    return library(root).find(s=>s.writes.includes(name+'.js')).id;
  }
  return {root,db,train,put};
}

test('graph orders dependencies and limits edit scope',t=>{
  const {root,train}=fixture(t);
  train('payment');train('invoice','payment');
  const p=plan(root,'Fix invoice');
  assert.deepEqual(p.stages.map(s=>s.role),['dependency','target']);
  assert.doesNotMatch(brief(p),/edit payment/);
  assert.match(brief(p),/edit invoice/);
  assert.deepEqual(plan(root,'Fix invoice then update checkout').stages.map(s=>s.role),['target','target']);
  assert.ok(plan(root,'Fix invoice then update unknown').reason);
});
test('cycles block composite plans',t=>{
  const {root,train}=fixture(t);
  train('payment','invoice');train('invoice','payment');
  assert.match(plan(root,'Fix checkout').reason,/Cyclic/);
});
test('templates bind across projects without importing trust',t=>{
  const a=fixture(t),b=fixture(t);
  const data=template(a.root,a.train('payment'),'payment');
  const file=path.join(a.root,'transfer.json');
  a.put('transfer.json',JSON.stringify(data));
  const bound=adapt(b.root,file,'shipping');
  assert.equal(bound.status,'unverified transfer');
  assert.equal(bound.stages[0].check,'node --test shipping.test.js');
  assert.equal(library(b.root).length,0);
  assert.throws(()=>adapt(b.root,file,'unknown'));
  assert.throws(()=>adapt(b.root,file,'../payment'));
  a.put('transfer.json',JSON.stringify({...data,check:data.check+' && echo unsafe'}));
  assert.throws(()=>adapt(b.root,file,'payment'));
  assert.throws(()=>template(a.root,a.train('invoice','payment'),'invoice'));
});
test('teaching, forgetting, feedback and storage',t=>{
  const {root,db,train}=fixture(t);
  const id=train('shipping');
  const phrase='parcel station';
  assert.equal(decision(root,'Fix '+phrase).ctx,undefined);
  edit(root,id,'teach',phrase,Array(384).fill(.01));
  assert.equal(decision(root,'Fix '+phrase).match,'taught');
  assert.equal(samples(root).get(id).length,1);
  assert.ok(!fs.readFileSync(path.join(db,id+'.skill'),'utf8').includes('parcel'));
  edit(root,id,'unlearn');
  assert.equal(samples(root).get(id).length,0);
  assert.equal(decision(root,'Fix '+phrase).ctx,undefined);
  edit(root,id,'miss');edit(root,id,'helpful');
  assert.equal(library(root)[0].misses,0);
  edit(root,id,'miss');edit(root,id,'miss');
  assert.equal(library(root)[0].state,'muted');
  edit(root,id,'enable');
  assert.equal(library(root)[0].state,'ready');
});
test('budget controls prompt hooks, including zero',t=>{
  const {root,train}=fixture(t);
  train('shipping');
  assert.equal(budget(root),65);
  assert.throws(()=>budget(root,66));
  assert.throws(()=>budget(root,1.5));
  for(const limit of [3,0]){
    budget(root,limit);
    assert.equal(decision(root,'Update postage').ctx,undefined);
    assert.deepEqual(hook({hook_event_name:'UserPromptSubmit',session_id:'a',prompt:'Update postage'},root),{});
  }
});
test('semantic fallback is opt-in and respects intent and caps',async t=>{
  const {root,train}=fixture(t);
  train('shipping');
  assert.equal(semanticMode(root),false);
  semanticMode(root,'on');
  assert.equal((await smartDecision(root,'Explain shipping')).ctx,undefined);
  assert.match((await smartDecision(root,'Fix postage')).ctx,/shipping/);
  budget(root,0);
  assert.equal((await smartDecision(root,'Fix shipping')).ctx,undefined);
});
test('automatic examples require two sessions, opt-in and surviving evidence',t=>{
  const {root,train}=fixture(t);
  const id=train('payment'),vec=Array(384).fill(.02);
  assert.equal(annotate(root,'payment1',vec),false);
  semanticMode(root,'auto');
  assert.equal(annotate(root,'missing',vec),false);
  assert.equal(annotate(root,'payment1',vec),true);
  assert.equal(learnedSamples(root).size,0);
  assert.equal(annotate(root,'payment2',vec),true);
  assert.equal(learnedSamples(root).get(id).length,2);
  semanticMode(root,'on');
  assert.equal(learnedSamples(root).size,0);
  semanticMode(root,'auto');
  edit(root,id,'unlearn');
  assert.equal(learnedSamples(root).size,0);
  for(const n of [1,2])annotate(root,'payment'+n,vec);
  capture(root,{session_id:'failed',turn_id:'1'},observe(root,'node --test payment.test.js','# fail 1',false),false);
  assert.equal(learnedSamples(root).size,0);
});
test('MCP negotiation, recall, silence, planning and argument validation',t=>{
  const {root,train}=fixture(t);
  train('payment');
  const call=(name,task)=>({method:'tools/call',params:{name,arguments:{task}}});
  const messages=[{method:'tools/list'},{method:'initialize',params:{protocolVersion:'2025-06-18'}},
    {method:'notifications/initialized'},{method:'tools/list'},call('repostride_recall','Update checkout'),
    call('repostride_recall','Update unknown'),call('repostride_plan','Fix payment'),call('exec','x')];
  const input=messages.map((m,i)=>JSON.stringify({jsonrpc:'2.0',id:i===2?undefined:i,...m})).join('\n')+'\n';
  const result=spawnSync(process.execPath,[cli,'mcp',root],{input,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  const replies=result.stdout.trim().split('\n').map(x=>JSON.parse(x));
  assert.equal(replies.length,7);
  assert.equal(replies[0].error.code,-32002);
  assert.equal(replies[1].result.protocolVersion,'2025-06-18');
  assert.equal(replies[2].result.tools.length,2);
  assert.match(replies[3].result.content[0].text,/payment.js/);
  assert.deepEqual(replies[4].result.content,[]);
  assert.match(replies[5].result.content[0].text,/payment.test/);
  assert.equal(replies[6].error.code,-32602);
});
test('offline tour leaves current folder alone',t=>{
  const {root}=fixture(t);
  const before=fs.readdirSync(root);
  const r=spawnSync(process.execPath,[cli,'tour'],{cwd:root,encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/reminder withheld/);
  assert.match(r.stdout,/two sample transcripts/);
  assert.match(r.stdout,/2 unchanged logs reused/);
  assert.deepEqual(fs.readdirSync(root),before);
});
test('paired usage distinguishes cached tokens and rejects incomplete runs',async t=>{
  const {root,put}=fixture(t);
  const log=(n,k)=>JSON.stringify({type:'turn.completed',usage:{input_tokens:n,cached_input_tokens:k,output_tokens:20}});
  put('a',log(100,90));put('b',log(40,0));
  const files=['a','b'].map(f=>path.join(root,f));
  const result=await compare(...files);
  assert.equal(result.totalReductionPct,50);
  assert.equal(result.uncachedPlusOutputReductionPct,-100);
  assert.equal((await compare(...files,...files.reverse())).totalReductionPct,0);
  put('a',log(100,90)+'\n{"type":"turn.started"}');
  await assert.rejects(compare(...files),/complete/);
  put('a',log(40,41));
  await assert.rejects(compare(...files),/inconsistent/);
});
