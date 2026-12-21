import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {decisions,proposals} from '../src/decisions.mjs';
import {compactCommand} from '../src/compact.mjs';
import {capture,library,budget,edit} from '../src/library.mjs';
import {patterns,previewPattern,assist} from '../src/planner.mjs';
import {procedure,skills} from '../src/skills.mjs';
import {observe} from '../src/procedures.mjs';
import {serveMap} from '../src/ui.mjs';

function setup(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'r9-')),root=path.join(dir,'app');
  fs.mkdirSync(root);
  const before=process.env.REPOSTRIDE_DECISION_HOME;
  process.env.REPOSTRIDE_DECISION_HOME=path.join(dir,'notes');
  t.after(()=>{
    if(before===undefined)delete process.env.REPOSTRIDE_DECISION_HOME;else process.env.REPOSTRIDE_DECISION_HOME=before;
    fs.rmSync(dir,{recursive:true,force:true});
  });
  const put=(name,text='')=>fs.writeFileSync(path.join(root,name),text);
  const cli=(...args)=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('../bin/repostride.mjs',import.meta.url)),...args],{cwd:root,encoding:'utf8'}));
  function add(name,learn=true){
    put(name+'.js');put(name+'.test.js',"require('./"+name+"')");
    if(learn)for(const n of [1,2]){
      const row={session_id:name+n,turn_id:'1'};
      capture(root,{...row,tool_name:'Edit',tool_input:{file_path:name+'.js'}},null,true);
      capture(root,row,observe(root,'node --test '+name+'.test.js','# pass 1\n# fail 0',true),true);
    }
  }
  return {root,cli,add,put};
}
test('init suggests conventions without changing hooks, downloading or approving',t=>{
  const {root,put,cli}=setup(t);put('pnpm-lock.yaml');
  put('package.json',JSON.stringify({dependencies:{stripe:'1.0.0'}}));
  const state=cli('init','--no-history');
  assert.equal(state.proposed.length,2);assert.ok(Array.isArray(state.agents));
  assert.deepEqual(cli('decisions').approved,[]);
  for(const name of ['.codex','.claude','node_modules'])assert.ok(!fs.existsSync(path.join(root,name)));
  assert.equal(cli('decide','Fix package installation').ctx,undefined);
  cli('decisions','approve','packages');
  assert.match(cli('decide','Fix package installation').ctx,/pnpm/);
  put('yarn.lock');assert.equal(cli('decide','Fix package installation').ctx,undefined);
  assert.equal(proposals(root).length,1);
});
test('decision recall is topic-specific, project-local and budgeted',async t=>{
  const {root,put}=setup(t);
  decisions(root,['set','auth','Use the shared session provider.']);
  assert.match((await assist(root,'Fix login')).ctx,/session provider/);
  for(const q of ['Fix invoice','Do not fix login','Explain authentication'])
    assert.equal((await assist(root,q)).ctx,undefined);
  assert.throws(()=>decisions(root,['set','auth','password: 123']));
  const other=path.join(root,'other');fs.mkdirSync(other);
  assert.equal((await assist(other,'Fix login')).ctx,undefined);
  budget(root,3);assert.equal((await assist(root,'Fix login')).ctx,undefined);
  budget(root,0);assert.equal((await assist(root,'Fix login')).ctx,undefined);
  decisions(root,['delete','auth']);assert.equal(decisions(root).approved.length,0);
});
test('procedure evidence separates prior reads from reads after writes',()=>{
  const p=procedure({steps:[{action:'read',file:'input.js'},{action:'write',file:'new.js'},
    {action:'read',file:'new.js'}],dependencies:['dep.js'],command:'node --test new.test.js'});
  assert.deepEqual(p.requires,['dep.js','input.js']);assert.deepEqual(p.changed,['new.js']);
});
test('variable steps are evidence for review only',()=>{
  const row={command:'node --test tax.test.js',state:'ready',confidence:80,observations:[],dependencies:[],writes:['tax.js'],reads:[],steps:[{action:'write',file:'tax.js'}]};
  const extra={action:'read',file:'rules.js'};
  const [v]=skills(null,[{...row,id:'a'},{...row,id:'b',reads:['rules.js'],steps:[extra,...row.steps]}]).alternatives;
  assert.deepEqual(v.shared,row.steps);assert.deepEqual(v.varying,[{step:extra,ids:['b']}]);assert.ok(v.reviewOnly);
});
test('patterns require two reliable modules and bind only to existing local files',t=>{
  const {root,add,cli}=setup(t);add('billing');
  assert.equal(patterns(library(root)).length,0);add('tax');
  const [p]=cli('patterns');assert.equal(p.examples.length,2);
  assert.throws(()=>previewPattern(root,p.id,'orders'));
  assert.throws(()=>previewPattern(root,p.id,'../orders'));
  add('orders',false);
  const view=cli('patterns',p.id,'orders');
  assert.equal(view.status,'unverified transfer');assert.equal(view.stages[0].check,'node --test orders.test.js');
  assert.equal(library(root).length,2);
  edit(root,p.examples[0].id,'mute');assert.throws(()=>previewPattern(root,p.id,'orders'));
});
test('search output keeps every suffix and diagnostics, diff requires saved original',()=>{
  const paths=Array.from({length:15},(_,i)=>'src/lib/checkout/components/'+i+'.js:12:abc\n').join('');
  const shown=compactCommand(paths+'warning: skipped\n','rg abc');
  assert.ok(shown.length<paths.length);assert.match(shown,/warning: skipped/);
  for(let i=0;i<15;i++)assert.ok(shown.includes(i+'.js:12:abc'));
  const diff='diff --git a/a b/a\n@@ -1 +1 @@\n'+' unchanged source context\n'.repeat(8)+'+changed\n-removed\n';
  assert.equal(compactCommand(diff,'git diff'),diff);
  const compact=compactCommand(diff,'git diff',true);
  assert.ok(compact.length<diff.length);assert.ok(compact.endsWith('+changed\n-removed\n'));
  const progress='Progress: resolved 5, reused 1, downloaded 1, added 3\n'.repeat(10);
  assert.match(compactCommand(progress+'ERROR invalid\n','pnpm install'),/folded 8 progress lines[\s\S]*ERROR invalid/);
});
test('dashboard shows evidence and protects mute and enable controls',async t=>{
  const {root,add}=setup(t);add('tax');add('invoice');
  const {server,url}=await serveMap(root);t.after(()=>server.close());
  const map=await (await fetch(url+'map')).json(),s=map.items[0];
  assert.equal(map.templates.length,1);assert.ok(s.info.confidence>=65);
  const endpoint=url+'item/'+s.id+'/mute';
  assert.equal((await fetch(endpoint,{method:'POST'})).status,403);
  const u=new URL(url),headers={Origin:u.origin,'X-RepoStride':u.pathname.split('/')[1]};
  const request={method:'POST',headers,body:'Fix tax'};
  const result=await (await fetch(url+'preview',request)).json();
  assert.match(result.ctx,/tax\.test\.js/);
  assert.equal((await fetch(url+'preview',{...request,headers:{}})).status,403);
  assert.equal((await fetch(url+'preview',{...request,body:'x'.repeat(4097)})).status,413);
  for(const mode of ['mute','enable']){
    assert.equal((await fetch(url+'item/'+s.id+'/'+mode,{method:'POST',headers})).status,200);
    assert.equal(library(root).find(r=>r.id===s.id).state,mode==='mute'?'muted':'ready');
  }
});
