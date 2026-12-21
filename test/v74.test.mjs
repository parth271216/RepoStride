import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {hook,init} from '../src/engine.mjs';
import {track,handoff,efficiency} from '../src/continuity.mjs';
import {budget,metric,stats} from '../src/library.mjs';
import {serveMap} from '../src/ui.mjs';
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'r74-'));
  t.after(()=>fs.rmSync(root,{force:true,recursive:true}));
  init(root);
  fs.writeFileSync(path.join(root,'cart.js'),'// private content');
  return root;
}
test('handoff is explicit, scoped, bounded and rejected on drift',t=>{
  const root=fixture(t);
  hook({session_id:'a',tool_name:'Edit',hook_event_name:'PostToolUse',tool_response:{},tool_input:{file_path:'cart.js'}},root,'claude');
  assert.throws(()=>handoff(root));
  const text=handoff(root,'save','Check totals');
  assert.match(text,/cart.js/);assert.doesNotMatch(text,/private/);
  const take=()=>hook({session_id:'b',hook_event_name:'UserPromptSubmit',prompt:'Continue RepoStride handoff'},root,'codex');
  assert.equal(take().hookSpecificOutput.additionalContext,text);
  assert.deepEqual(take(),{});
  assert.throws(()=>handoff(fixture(t)));
  budget(root,0);assert.throws(()=>handoff(root));budget(root,65);
  fs.writeFileSync(path.join(root,'cart.js'),'changed');
  assert.throws(()=>handoff(root),/changed/);
  handoff(root,'clear');assert.throws(()=>handoff(root));
});
test('loop warning once, isolated by session, reset on success and muted by zero budget',t=>{
  const root=fixture(t);
  const fire=(id,ok=false)=>track(root,id,'launcher',{command:'npm test',ok});
  assert.equal(fire('a'),undefined);fire('a');fire('b');
  assert.match(fire('a'),/3 times/);assert.equal(fire('a'),undefined);
  fire('a',true);fire('a');fire('a');budget(root,0);
  assert.equal(fire('a'),undefined);
  assert.equal(efficiency(stats(root)).loops,2);
});
test('connected failures produce a bounded warning and no raw command in activity',t=>{
  const root=fixture(t);
  const fail=id=>hook({session_id:'cx',tool_use_id:id,hook_event_name:'PostToolUseFailure',tool_name:'Bash',
    tool_input:{command:'node privateTool.js'},error:'bad'},root,'claude');
  fail('a');fail('b');assert.match(fail('c').hookSpecificOutput.additionalContext,/failed/);
  assert.deepEqual(fail('d'),{});
  for(const f of fs.readdirSync(init(root)).filter(f=>f.endsWith('.activity')))
    assert.doesNotMatch(fs.readFileSync(path.join(init(root),f),'utf8'),/privateTool/);
});
test('live metrics distinguish metered usage and output reduction',async t=>{
  const root=fixture(t),{server,url}=await serveMap(root);t.after(()=>server.close());
  const get=async()=> (await (await fetch(url+'map')).json()).efficiency;
  assert.equal((await get()).turns,0);
  const row={session_id:'s'};
  metric(root,row,'turn',0,0,{commands:1,input:100,cached:80,output:7});
  metric(root,row,'hint',0,12);metric(root,row,'wrapped',200,50);
  const r=await get();assert.equal(r.total,107);assert.equal(r.uncached,20);assert.equal(r.netBytes,138);
});
