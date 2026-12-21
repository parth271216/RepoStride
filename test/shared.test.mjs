import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {indexProject} from '../src/project.mjs';
import {smartDecision} from '../src/semantic.mjs';
import {budget} from '../src/library.mjs';

test('shared files require one matching test and a corroborating implementation',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'r73-shared-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const put=(file,body)=>fs.writeFileSync(path.join(root,file),body);
  put('index.js','function invoice(){ return customer.balance + regional.tax }');
  for(const name of ['invoice','refund'])put(name+'.test.js',"require('./index')");
  indexProject(root);
  const ask=async prompt=>(await smartDecision(root,prompt)).ctx;
  const q='Fix invoice balance calculation for regional tax';
  assert.match(await ask(q),/invoice.test.js/);
  for(const text of ['Fix invoice','Fix invoice logo','Fix invoice and refund balance for regional tax','Do not fix invoice balance for regional tax'])
    assert.equal(await ask(text),undefined);
  budget(root,0);assert.equal(await ask(q),undefined);budget(root,65);
  put('invoice.test.js','// disconnected');
  assert.equal(await ask(q),undefined);
  assert.equal(await ask(q),undefined);
});
