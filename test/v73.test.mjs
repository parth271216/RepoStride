import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import {tracker,rememberUse,declarations,symbolKey} from '../src/location.mjs';
import {indexProject} from '../src/project.mjs';
import {smartDecision} from '../src/semantic.mjs';
import {compact} from '../src/compact.mjs';
test('function hints validate current files, respect ambiguity and expire feedback on changes',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'r73-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const put=(name,body)=>fs.writeFileSync(path.join(root,name),body);
  put('cart.js','// demo\nexport function totalCost(items){}');
  put('cart.test.js',"require('./cart')");
  indexProject(root);
  const ask=()=>smartDecision(root,'Fix totalCost');
  const {feedbackKey,ctx}=await ask();
  assert.match(ctx,/cart.js:2/);
  assert.ok(!fs.readFileSync(path.join(root,'.repostride/project.json'),'utf8').includes('totalCost'));
  for(let i=0;i<3;i++)rememberUse(root,feedbackKey,{});
  assert.equal((await ask()).ctx,undefined);
  put('cart.js','function totalCost(){}');
  assert.equal((await ask()).ctx,undefined);
  assert.match((await ask()).ctx,/cart.js:1/);
  put('tax.js','function totalCost(){}');
  indexProject(root);
  assert.equal((await ask()).ctx,undefined);
});
test('Python and arrow declarations skip standalone block comments',()=>{
  assert.equal(declarations('a.py','"""demo\n def bad():\n"""\nasync def count_rows(x):')[symbolKey('count_rows')],4);
  const js=declarations('a.ts','/*\nfunction bad(){}\n*/\nexport const costOf = (n:number) => n');
  assert.deepEqual(js,{[symbolKey('costOf')]:4});
});
test('track read, search, edit and test separately',()=>{
  const tr=tracker(process.cwd(),'cart.js','cart.test.js');
  for(const command of ['git ls-files','cat cart.js','node --test cart.test.js'])tr.record({type:'command_execution',command,exit_code:0});
  tr.record({type:'file_change',status:'completed',changes:[{path:'cart.js'}]});
  assert.deepEqual(tr.evidence,{opened:true,edited:true,checked:true,broad:true});
});
test('TAP diagnostic folding keeps warnings, failures and totals',()=>{
  const tests=Array.from({length:8},(_,i)=>'# Subtest: foo '+i+'\nok '+(i+1)+' - foo '+i+'\n  ---\n  duration_ms: 1\n  ...\n').join('');
  const tail='Warning: limit\nnot ok 9 - bad\n# pass 8\n# fail 1\n';
  const result=compact(tests+tail);
  assert.equal(result.passes,6);
  assert.ok(result.text.endsWith(tail));
});
