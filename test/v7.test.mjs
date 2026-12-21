import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {capture,decision,library} from '../src/library.mjs';
import {observe} from '../src/procedures.mjs';
import {indexProject,related} from '../src/project.mjs';
import {discoverHistory} from '../src/history.mjs';
import {exportTeam,importTeam} from '../src/team.mjs';
import {serveMap} from '../src/ui.mjs';

function fixture(t){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'repostride-seven-'));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const root=path.join(base,'repo');
  fs.mkdirSync(root);
  const put=(name,data='')=>{
    const f=path.resolve(root,name);
    fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,data);return f;
  };
  const learn=(name,summary='')=>{
    put(name+'.js','/** '+summary+' */');put(name+'.test.js');
    for(const n of [1,2]){
      const row={session_id:name+n,turn_id:'a'};
      capture(root,{...row,tool_name:'Edit',tool_input:{file_path:name+'.js'}},null,true);
      capture(root,row,observe(root,'node --test '+name+'.test.js','# pass 1\n# fail 0',true),true);
    }
  };
  const env={CODEX_HOME:path.join(base,'cx'),CLAUDE_CONFIG_DIR:path.join(base,'cc')};
  return {base,root,put,learn,env};
}
test('default setup needs no download or agent integration',t=>{
  const {root,base}=fixture(t);
  const home=path.join(base,'model');
  const out=execFileSync(process.execPath,[fileURLToPath(new URL('../bin/repostride.mjs',import.meta.url)),'setup'],
    {cwd:root,env:{...process.env,REPOSTRIDE_MODEL_HOME:home},encoding:'utf8'});
  assert.equal(JSON.parse(out).model.enabled,false);
  assert.equal(fs.existsSync(home),false);
  assert.deepEqual(fs.readdirSync(root),['.repostride']);
});
test('distinguish version control, shopping, action words and HTTP status',t=>{
  const {root,learn}=fixture(t);
  learn('checkout','Handle a purchase');learn('login');learn('handler404','Respond with HTTP 404');
  assert.equal(decision(root,'Fix the checkout branch command').ctx,undefined);
  assert.match(decision(root,'Fix checkout').ctx,/checkout/);
  assert.match(decision(root,'Fix sign in').ctx,/login/);
  assert.equal(decision(root,'Fix HTTP 500 handler').ctx,undefined);
  assert.match(decision(root,'Fix HTTP 404 handler').ctx,/404/);
});
test('refresh source, test and expired project map without trusting stale links',t=>{
  const {root,put}=fixture(t);
  put('tax.js');put('tax.test.js',"require('./tax')");
  indexProject(root);
  put('tax.js','const rate=1');
  assert.equal(related(root,'tax.js',true).length,0);
  assert.ok(related(root,'tax.js')[0].direct);
  put('tax.test.js','// gone');
  assert.equal(related(root,'tax.js')[0].direct,false);
  const file=path.join(root,'.repostride','project.json');
  const data=JSON.parse(fs.readFileSync(file));data.time=1;put(file,JSON.stringify(data));
  assert.ok(related(root,'tax.js').length);
  assert.ok(JSON.parse(fs.readFileSync(file)).time>1);
});
test('both supported history formats are scoped, previewed and scrubbed',t=>{
  const {root,put,base,env}=fixture(t);
  for(const name of ['one','two','other','failed','unknown']){
    put(name+'.js');put(name+'.test.js');
  }
  const jsonl=rows=>rows.map(x=>JSON.stringify(x)).join('\n');
  const add=(name,cwd,bad=false)=>put('../cc/projects/folder/'+name+'.jsonl',jsonl([
    {type:'assistant',cwd,message:{content:[{type:'tool_use',name:'Edit',input:{file_path:name+'.js',old_string:'PRIVATE'}}]}},
    {type:'assistant',cwd,message:{content:[{type:'tool_use',name:'Bash',id:'b',input:{command:'node --test '+name+'.test.js'}}]}},
    {type:'user',cwd,message:{content:[{type:'tool_result',tool_use_id:'b',is_error:bad,content:'PRIVATE'}]}}
  ]));
  add('one',root);add('other',base);add('failed',root,true);add('unknown',undefined);
  const cx=[
    {type:'session_meta',payload:{cwd:root}},
    {type:'response_item',payload:{type:'custom_tool_call',name:'apply_patch',input:'*** Update File: two.js\n+PRIVATE'}},
    {type:'response_item',payload:{type:'function_call',name:'exec_command',call_id:'x',arguments:JSON.stringify({cmd:'node --test two.test.js'})}},
    {type:'response_item',payload:{type:'function_call_output',call_id:'x',output:'Process exited with code 0\nPRIVATE'}}
  ];
  put('../cx/sessions/year/log.jsonl',jsonl(cx));
  assert.equal(discoverHistory(root,false,env).links.length,2);
  assert.equal(fs.existsSync(path.join(root,'.repostride')),false);
  const result=discoverHistory(root,true,env);
  assert.deepEqual(result.links.map(r=>r.source).sort(),['one.js','two.js']);
  assert.equal(library(root).length,0);
  assert.doesNotMatch(fs.readFileSync(path.join(root,'.repostride','history.json'),'utf8'),/PRIVATE/);
  assert.equal(related(root,'two.js')[0].direct,false);
  put('../cx/sessions/year/log.jsonl',jsonl([...cx,{type:'turn_context',payload:{cwd:base}}]));
  assert.equal(discoverHistory(root,false,env).links.length,1);
});
test('shared links are deterministic, path-only, unverified and revision bound',t=>{
  const {root,put,learn}=fixture(t);learn('amount','private words');
  const data=exportTeam(root);
  assert.equal(data.links.length,1);
  assert.deepEqual(exportTeam(root),data);
  assert.doesNotMatch(JSON.stringify(data),/private|command|session|confidence/);
  const f=put('links.json',JSON.stringify(data));
  assert.equal(importTeam(root,f).saved,false);
  assert.equal(importTeam(root,f,true).verified,false);
  assert.equal(related(root,'amount.js')[0].direct,false);
  put(f,JSON.stringify({...data,command:'run'}));assert.throws(()=>importTeam(root,f));
  put(f,JSON.stringify(data));put('amount.js','new');assert.throws(()=>importTeam(root,f));
});
test('demo is isolated and destructive actions require the local capability and origin',async t=>{
  const {root}=fixture(t);
  const {server,url}=await serveMap(root,true);
  t.after(()=>server.close());
  const map=async()=>await (await fetch(url+'map')).json();
  const {items}=await map();
  assert.ok(items.length>1);
  const target=url+'item/'+items[0].id;
  const {origin,pathname}=new URL(url);
  assert.equal((await fetch(origin+'/map')).status,403);
  assert.equal((await fetch(target,{method:'DELETE'})).status,403);
  const headers={origin:'https://example.invalid','x-repostride':pathname.split('/')[1]};
  assert.equal((await fetch(target,{method:'DELETE',headers})).status,403);
  headers.origin=origin;
  assert.ok((await fetch(target,{method:'DELETE',headers})).ok);
  assert.equal((await map()).items.length,items.length-1);
  assert.deepEqual(fs.readdirSync(root),[]);
});

test('paired usage separates cached input and failed checks, and rejects duplicate logs',async t=>{
  const {put}=fixture(t);
  const {report}=await import('../bench/paired.mjs');
  const usage=(name,input,cached,output)=>put(name,JSON.stringify({type:'turn.completed',usage:{input_tokens:input,cached_input_tokens:cached,output_tokens:output}}));
  const pair={repo:'a',task:'a',repeat:1,base:usage('a.jsonl',100,70,10),withRepoStride:usage('b.jsonl',90,50,5),passBase:true,passRepoStride:false};
  const study={model:'fixture',effort:'test',rates:{uncached:2,cached:1,output:4},pairs:[pair]};
  const f=put('study.json',JSON.stringify(study));
  const summary=await report(f);
  assert.equal(summary.all.uncached.increased,1);
  assert.equal(summary.all.total.withRepoStride,95);
  assert.equal(summary.all.estimatedUSD.base,170/1e6);
  assert.equal(summary.bothPassed.pairs,0);
  pair.withRepoStride=pair.base;put(f,JSON.stringify(study));
  await assert.rejects(()=>report(f),/Reused log/);
});
