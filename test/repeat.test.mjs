import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {compare} from '../src/compare.mjs';
import {addSample,costSignal} from '../src/efficiency.mjs';
import {offerFor} from '../src/library.mjs';

test('two independent repeat losses suppress even small regressions, not a single loss',()=>{
  let rows=[];
  for(const id of [1,2,3,4]){
    rows=addSample(rows,String(id),'fix fee',id>2,{input:4000,cached:3000,output:300,commands:id>2?4:3});
    assert.equal(costSignal(rows,'fix fee'),id===4?'higher':undefined);
  }
  assert.equal(costSignal(rows,'fix other'),undefined);
  rows=addSample(rows,'5','fix fee',true,{input:3900,cached:3000,output:300,commands:2});
  assert.equal(costSignal(rows,'fix fee'),'mixed');
});

test('verified route keeps prerequisite read, edits and test without duplicate target',()=>{
  const steps=['config.js','a.js','a.js','b.js'].map((file,i)=>({file,action:i<2?'read':'write'}));
  const r=offerFor('.', 'Fix fee',{steps,confidence:99,reads:['config.js','a.js'],writes:['a.js','b.js'],command:'node --test fee.test.js'},65);
  assert.equal(r.ctx,'Prior: read config.js → edit a.js → edit b.js → node --test fee.test.js');
});

test('paired counts distinguish searches, test invocations and duplicate start events',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'comparison-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const files=['off','on'].map(name=>path.join(dir,name));
  for(const [i,file] of files.entries()){
    const cmds=['pwsh -Command \'Get-ChildItem -Name; git grep foo\'','node --test fee.test.js'].slice(i);
    const events=cmds.flatMap(command=>['item.started','item.completed'].map(type=>({type,item:{type:'command_execution',command}})));
    events.push({type:'turn.completed',usage:{input_tokens:30,cached_input_tokens:20,output_tokens:1}});
    fs.writeFileSync(file,events.map(e=>JSON.stringify(e)).join('\n'));
  }
  const r=await compare(...files);
  assert.equal(r.fewerCommands,1);
  assert.equal(r.fewerSearches,1);
  assert.equal((await compare(...files.reverse())).fewerCommands,-1);
});
