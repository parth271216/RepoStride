import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {version} from '../src/version.mjs';
import {configure,verify} from '../src/setup.mjs';
import {recorder} from '../src/codex.mjs';
import {decision,intentAllowed} from '../src/library.mjs';
import {available} from '../src/engine.mjs';

function project(t){
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'stride beta5 ')));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return root;
}
const runtime=root=>path.join(root,'.repostride','runtime-'+version,'bin','repostride.mjs');
function run(root,args,input){
  return execFileSync(process.execPath,[runtime(root),...args],{cwd:root,input:JSON.stringify(input),encoding:'utf8'}).trim();
}
function seed(root){
  fs.writeFileSync(path.join(root,'shipping.test.cjs'),'// test');
  for(const n of [1,2]){
    fs.writeFileSync(path.join(root,'shipping.js'),'module.exports='+n);
    const send=recorder(root,'Update shipping');
    send({type:'thread.started',thread_id:'demo-'+n});
    send({type:'turn.started'});
    send({type:'item.completed',item:{type:'file_change',status:'completed',changes:[{path:'shipping.js',kind:'update'}]}});
    send({type:'item.completed',item:{type:'command_execution',command:'node --test shipping.test.cjs',exit_code:0,aggregated_output:'# tests 1\n# pass 1\n# fail 0'}});
    send({type:'turn.completed'});
  }
}
for(const [agent,settings] of [['claude','.claude/settings.local.json'],['codex','.codex/hooks.json']]){
  test(agent+' reconnect preserves old runtime and unrelated hooks',t=>{
    const root=project(t);
    configure(root,'init',agent);
    const file=path.join(root,settings),old='runtime-10.2.0-beta.2';
    const config=JSON.parse(fs.readFileSync(file,'utf8').replaceAll('runtime-'+version,old));
    config.hooks.UserPromptSubmit.push({hooks:[{type:'command',command:'another-hook'}]});
    fs.writeFileSync(file,JSON.stringify(config));
    const prev=path.join(root,'.repostride',old);
    fs.renameSync(path.dirname(path.dirname(runtime(root))),prev);
    const legacy=path.join(prev,'bin','repostride.mjs');
    fs.writeFileSync(legacy,'old file');
    assert.match(verify(root,{}),/Reconnect/);
    configure(root,'init',agent);
    configure(root,'init',agent);
    assert.equal(fs.readFileSync(legacy,'utf8'),'old file');
    assert.equal(run(root,['--version']),version);
    const updated=fs.readFileSync(file,'utf8');
    assert.ok(!updated.includes(old)&&updated.includes('another-hook'));
    assert.equal(JSON.parse(updated).hooks.UserPromptSubmit.length,2);
    fs.appendFileSync(runtime(root),'// local edit');
    assert.throws(()=>configure(root,'init',agent),/differs/);
  });
  test(agent+' installed hook respects constraints, workspace and duplicate protection',t=>{
    const root=project(t);
    configure(root,'init',agent);seed(root);
    const fire=(prompt,cwd=root)=>JSON.parse(run(root,['hook',agent],{hook_event_name:'UserPromptSubmit',session_id:'test',cwd,prompt}));
    assert.deepEqual(fire('Update postage',os.tmpdir()),{});
    assert.deepEqual(fire("Update postage, don't run tests"),{});
    const prompt='Update postage without changing the UI';
    assert.equal(fire(prompt).hookSpecificOutput?.additionalContext,'Prior check: node --test shipping.test.cjs');
    assert.deepEqual(fire(prompt),{});
    assert.match(run(root,['verify']),/returned a hint/);
  });
}
test('limited editing does not authorize unrelated actions',t=>{
  const root=project(t);seed(root);
  for(const suffix of [' only',', do not change docs',' without changing the UI',', don’t touch the README']){
    assert.equal(decision(root,'Update postage'+suffix,available).ctx,'Prior check: node --test shipping.test.cjs');
  }
  for(const prompt of ['Update postage without tests','Update postage, skip tests','Update postage, do not change docs or run tests','Why update postage?','Do not update postage','Update postage, read-only']){
    assert.ok(!decision(root,prompt,available).ctx,prompt);
  }
});
test('Claude disabled hooks are diagnosed and left disabled',t=>{
  const root=project(t);
  configure(root,'init','claude');
  const file=path.join(root,'.claude/settings.local.json');
  const data=JSON.parse(fs.readFileSync(file));
  fs.writeFileSync(file,JSON.stringify({...data,disableAllHooks:true}));
  assert.match(verify(root,{}),/hooks disabled/);
  assert.ok(JSON.parse(fs.readFileSync(file)).disableAllHooks);
});

import {hookEvent} from '../src/events.mjs';
import {hookWorkspace} from '../src/engine.mjs';

test('Codex unified exec accepts complete status headers and ignores embedded claims',()=>{
  const text='Chunk ID: 1acb\nWall time: 0.25 seconds\nProcess exited with code 0\nOriginal token count: 10\nOutput:\n# pass 1';
  const read=tool_response=>hookEvent({tool_input:{command:'node --test fee.test.js'},tool_response});
  assert.equal(read(text).category,'success');
  assert.equal(read('ordinary text\n'+text),null);
  assert.equal(read(text.replace('Output:', '')),null);
  assert.notEqual(read({stdout:'ok',exit_code:0,interrupted:true}).category,'success');
});
test('hook workspace recognizes aliases but never sibling projects',t=>{
  const root=project(t),target=path.join(root,'target'),alias=path.join(root,'alias');
  fs.mkdirSync(target);
  fs.symlinkSync(target,alias,process.platform==='win32'?'junction':'dir');
  assert.ok(hookWorkspace({cwd:alias},target));
  assert.ok(!hookWorkspace({cwd:root},target));
  assert.ok(!hookWorkspace({cwd:'target'},target));
});

test('shipping reminders distinguish questions and scope from explicit restrictions',t=>{
  const root=project(t);seed(root);
  for(const prompt of ["Fix shipping.js, it's not calculating tax","Update postage without changing the API",
    "Why is postage wrong? Fix shipping","Update postage only","Update postage, don't change docs"]){
    assert.ok(intentAllowed(prompt),prompt);
    assert.ok(decision(root,prompt,available).ctx,prompt);
  }
  for(const prompt of ["Fix shipping without tests","Do not run tests on shipping.js","Why does shipping.js work this way?"]){
    assert.equal(intentAllowed(prompt),false,prompt);
    assert.ok(!decision(root,prompt,available).ctx,prompt);
  }
});
