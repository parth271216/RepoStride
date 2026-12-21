import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {noise,gitChanges,discover,related} from '../src/project.mjs';
import {conceptsFor} from '../src/query.mjs';
import {features,budget,library,capture,neighborTest,offerFor,edit} from '../src/library.mjs';
import {observe} from '../src/procedures.mjs';
import {assist} from '../src/planner.mjs';
import {importWorkflows,exportWorkflows} from '../src/sharing.mjs';
const cli=fileURLToPath(new URL('../bin/repostride.mjs',import.meta.url));
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'r101-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const put=(name,content='')=>fs.writeFileSync(path.join(root,name),content);
  put('cart.js',"require('./base')");put('base.js');put('cart.test.js',"require('./cart')");
  put('package.json',JSON.stringify({scripts:{build:'tsc',lint:'eslint'}}));
  const learn=(id,commands=[],command='node --test cart.test.js',prompt='Fix cart')=>{
    const row={session_id:id,turn_id:'1',prompt};
    const run=(cmd,ok)=>capture(root,{...row,tool_name:'Bash',tool_input:{command:cmd}},
      observe(root,cmd,ok?'# pass 1\n# fail 0':'# fail 1',ok),ok);
    for(const [cmd,ok=false] of commands)run(cmd,ok);
    capture(root,{...row,tool_name:'Edit',tool_input:{file_path:'cart.js'}},null,true);
    run(command,true);
  };
  const git=(...args)=>execFileSync('git',['-c','user.name=Sample','-c','user.email=test@example.invalid','-c','core.hooksPath=.no-hooks','-c','commit.gpgSign=false',...args],{cwd:root});
  return {root,put,learn,git};
}
test('plural module queries need source evidence and preserve extra scope vetoes',async t=>{
  const {root,put,learn}=fixture(t);
  put('cart.js','function calculateWholesaleSubtotal(){}');
  for(const id of ['one','two'])learn(id);
  const task='Fix carts with wholesale subtotal. Edit only implementation files. Check the fix locally.';
  assert.match((await assist(root,task)).ctx||'',/cart\.test\.js/);
  assert.ok(!(await assist(root,'Fix carts with artwork.')).ctx);
  assert.ok(!(await assist(root,task+' Delete other.js.')).ctx);
  put('cart.js','changed');
  assert.ok(!(await assist(root,task)).ctx);
});
test('skip mechanical changes while retaining real version repairs',()=>{
  for(const q of ['build(deps): lib','build(deps-dev): lib','chore(deps): x','ci(deps): x','Bump X from 1 to 2','bump the group','Merge pull request #55','v4.3.0','release 1.2.3'])assert.ok(noise(q),q);
  assert.ok(!noise('fix release parser on 1.2.3'));
});
test('bot edits cannot establish Git evidence and external bench leaves target unchanged',t=>{
  const {root,put,git}=fixture(t);
  git('init','-q');
  for(const [i,msg] of ['fix cart','chore(deps): bump A','build(deps): bump B'].entries()){
    put('cart.js','// '+i);put('cart.test.js',"require('./cart') // "+i);
    git('add','.');git('commit','-qm',msg);
  }
  assert.equal(gitChanges(root).length,3);
  assert.equal(discover(root,true).repeatedPairs,0);
  const report=JSON.parse(execFileSync(process.execPath,[cli,'bench','--repo',root],{encoding:'utf8'}));
  assert.deepEqual([report.scanned,report.noise,report.usable],[3,2,1]);
  // The initial commit included both cart.js and base.js alongside the test.
  assert.deepEqual(report.graph,{nodes:3,edges:2,hubs:1});
  assert.equal(report.cap.within,report.cap.total);
  assert.equal(report.silence.correct,6);
  assert.ok(!fs.existsSync(path.join(root,'.repostride')));
  assert.equal(git('status','--porcelain').length,0);
});
test('keep numeric identifiers intact and suppress conflicting retrieval',async t=>{
  const numbers=['4.3.0','4.3.1','1.12.0','004','22','404','500'];
  assert.deepEqual(conceptsFor(numbers.join(' ')+' 2'),numbers);
  assert.equal(new Set(numbers.flatMap(n=>features(n))).size,7);
  assert.deepEqual(features('2'),[]);
  const {root,learn}=fixture(t);
  for(const id of ['a','b'])learn(id,[],undefined,'Fix cart 4.3.0');
  assert.ok((await assist(root,'Fix cart 4.3.0')).ctx);
  assert.equal((await assist(root,'Fix cart 4.3.1')).ctx,undefined);
  assert.equal((await assist(root,'Fix cart 500')).ctx,undefined);
  assert.equal((await assist(root,'Fix cart 004')).ctx,undefined);
  assert.equal((await assist(root,'Fix cart 22')).ctx,undefined);
});
test('abandoned safe commands require distinct sessions and obey the budget',async t=>{
  const {root,learn}=fixture(t);
  for(const id of ['a','b'])learn(id,[['npm run lint'],['git diff'],['make check'],['make lint'],['make lint',true],['tsc --noEmit']]);
  const [route]=library(root);
  assert.deepEqual(route.avoid,['git diff','make check','tsc --noEmit']);
  assert.match((await assist(root,'Fix cart')).ctx,/Avoid: git diff/);
  budget(root,12);assert.doesNotMatch((await assist(root,'Fix cart')).ctx||'',/Avoid/);
});
test('red then green and unsafe command arguments do not become warnings',t=>{
  const {root,learn}=fixture(t);
  for(const id of ['a','b'])learn(id,[['git diff PRIVATE'],['node --test cart.test.js']]);
  assert.deepEqual(library(root)[0].avoid,[]);
  assert.doesNotMatch(JSON.stringify(library(root)),/PRIVATE/);
});
test('active shared file test selection is weighted, excludes stale routes and declines ties',t=>{
  const {root,learn}=fixture(t);
  for(const id of ['a','b'])learn(id);
  const [a]=library(root);
  const b={...a,id:'b',command:'node --test tax.test.js'},build={...a,id:'build',command:'npm run build'};
  assert.equal(neighborTest(build,[a,b]),undefined);
  assert.equal(neighborTest(build,[a,{...b,support:3}]),b.command);
  assert.equal(neighborTest(build,[a,{...b,state:'changed'}]),a.command);
  assert.equal(neighborTest(a,[b]),undefined);
  assert.equal(neighborTest({...build,steps:[{file:'other.js'}]},[a]),undefined);
  const result=offerFor(root,'Fix cart.js',build);
  assert.match(result.ctx,/Related test: node --test cart.test.js/);
  assert.ok(result.estimatedHint<=result.ceiling);
  assert.doesNotMatch(offerFor(root,'Fix cart.js',build,10).ctx||'',/Related/);
});
test('Git JSONL is deterministic, omits private evidence, and cannot grant local trust',t=>{
  const a=fixture(t),b=fixture(t);
  for(const id of ['PRIVATE1','PRIVATE2'])a.learn(id,[],undefined,'Fix cart PRIVATE');
  assert.equal(exportWorkflows(a.root).exported,1);
  const file=path.join(a.root,'.repostride/workflows.jsonl'),text=fs.readFileSync(file,'utf8');
  assert.doesNotMatch(text,/PRIVATE|embedding|prompt|session|label|observation/i);
  assert.ok(exportWorkflows(a.root).unchanged);
  fs.mkdirSync(path.join(b.root,'.repostride'));
  b.put('.repostride/workflows.jsonl',text+text+'{}\n');
  const result=importWorkflows(b.root);
  assert.deepEqual([result.imported,result.skipped,result.verified],[1,2,false]);
  assert.equal(library(b.root).length,0);
  assert.equal(related(b.root,'cart.js').length,1);
  b.put('base.js','// changed');
  assert.equal(importWorkflows(b.root).imported,0);
  assert.equal(related(b.root,'cart.js').length,0);
});
test('an install restriction permits checks while a test restriction stays binding',async t=>{
  const {root,learn}=fixture(t);
  learn('a');learn('b');
  assert.ok((await assist(root,'Fix cart.js. Work offline, no installs.')).ctx);
  assert.equal((await assist(root,'Fix cart.js. No installs. Skip tests.')).ctx,undefined);
});
test('first-day plugin matching uses the parent name and a current direct import',async t=>{
  const {root,put}=fixture(t);
  fs.mkdirSync(path.join(root,'catalog'));
  put('catalog/index.js');put('catalog.test.js',"require('./catalog')");
  const {indexProject}=await import('../src/project.mjs');
  indexProject(root);
  assert.equal((await assist(root,'Fix catalog plugin sorting. Work offline, no installs.')).test,'catalog.test.js');
  assert.equal((await assist(root,'Fix catalog and cart')).ctx,undefined);
  put('catalog.test.js','// changed');
  assert.equal((await assist(root,'Fix catalog plugin sorting')).ctx,undefined);
});
test('one session, muted and stale workflows never export',t=>{
  const {root,learn,put}=fixture(t);
  learn('a');assert.equal(exportWorkflows(root).exported,0);
  learn('b');const id=library(root)[0].id;
  edit(root,id,'mute');assert.equal(exportWorkflows(root).exported,0);
  edit(root,id,'enable');put('cart.test.js','// changed');assert.equal(exportWorkflows(root).exported,0);
});
