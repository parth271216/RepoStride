import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {compactHint,recorder} from '../src/codex.mjs';
import {library,decision,budget,edit} from '../src/library.mjs';
import {smartDecision} from '../src/semantic.mjs';
import {indexProject,prepare,related} from '../src/project.mjs';
import {serveMap} from '../src/ui.mjs';
import {reuse} from '../src/reuse.mjs';
import {three} from '../bench/three.mjs';

test('three-way study separates failures, cache, elapsed time, prices and reused logs',async t=>{
  const {root,put}=fixture(t);
  const record=(log,pass,seconds,input_tokens)=>{
    put(log,JSON.stringify({type:'turn.completed',usage:{input_tokens,cached_input_tokens:60,output_tokens:10}}));
    return {log,pass,seconds};
  };
  const run={repo:'demo',task:'fixture',repeat:1,plain:record('base',true,10,100),
    v71:record('old',false,8,70),v72:record('new',true,9,90)};
  const study=()=>{put('study.json',JSON.stringify({model:'test',effort:'fixture',
    rates:{cached:1,uncached:2,output:4},runs:[run]}));return three(path.join(root,'study.json'))};
  const result=await study();
  assert.equal(result.all.v72.uncached.vsPlainPct,25);
  assert.equal(result.all.v72.seconds.vsPlainPct,10);
  assert.equal(result.all.v72.estimatedUSD.total,160/1e6);
  assert.equal(result.allPassed.runs,0);
  run.v72=run.v71;
  await assert.rejects(study,/Reused/);
});

function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'repostride72-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const root=path.join(dir,'repo');
  const put=(name,data='')=>{
    const f=path.resolve(root,name);
    fs.mkdirSync(path.dirname(f),{recursive:true});
    fs.writeFileSync(f,data);
  };
  put('login.js','/** Process login credentials. */');
  put('login.test.js',"require('./login')");
  const cli=(...args)=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('../bin/repostride.mjs',import.meta.url)),...args],
    {cwd:root,encoding:'utf8',env:{...process.env,CODEX_HOME:path.join(dir,'cx'),CLAUDE_CONFIG_DIR:path.join(dir,'cc')}}));
  return {root,put,cli};
}
function stream(root,session,wrapper){
  const send=recorder(root,'Fix login',true,wrapper);
  send({type:'thread.started',thread_id:session});
  send({type:'turn.started'});
  const item=data=>send({type:'item.completed',item:data});
  const write=()=>item({type:'file_change',status:'completed',changes:[{kind:'update',path:'login.js'}]});
  write();
  item({type:'command_execution',command:wrapper?.wrapped||'node --test login.test.js',exit_code:0,aggregated_output:'# pass 1\n# fail 0'});
  return {send,item,write,complete:()=>send({type:'turn.completed'})};
}
test('failed, incomplete, superseded and nonzero Codex turns never promote a passed check',t=>{
  const {root}=fixture(t);
  for(const end of ['failed','error','missing','exit','laterEdit','laterFailure']){
    const {send,item,write,complete}=stream(root,end);
    assert.equal(library(root).length,0);
    if(end==='failed'||end==='error')send({type:end==='error'?'error':'turn.failed'});
    if(end==='laterEdit')write();
    if(end==='laterFailure')item({type:'command_execution',command:'other',exit_code:1});
    if(['laterEdit','laterFailure','exit'].includes(end))complete();
    send.finish(end!=='exit');
    assert.equal(library(root).length,0);
  }
});
test('read-only checks cannot revive a previous failed turn on the same thread',t=>{
  const {root}=fixture(t);
  stream(root,'shared').send({type:'turn.failed'});
  const send=recorder(root);
  send({type:'thread.started',thread_id:'shared'});
  send({type:'turn.started'});
  for(const command of ['cat login.js','node --test login.test.js'])
    send({type:'item.completed',item:{type:'command_execution',command,exit_code:0,aggregated_output:'# pass 1\n# fail 0'}});
  send({type:'turn.completed'});
  assert.equal(library(root).length,0);
});
test('Codex rechecks source, dependency and test at commit time',t=>{
  const {root,put}=fixture(t);
  put('login.js',"import './dep.js'");put('dep.js','module.exports=1');
  for(const file of ['dep.js','login.js','login.test.js']){
    const {send,complete}=stream(root,file);
    complete();put(file,'changed');
    send.finish(true);
    assert.equal(library(root).length,0);
  }
});
test('short compact hints use separate session keys and preserve verified command identity',t=>{
  const {root}=fixture(t),command='node --test login.test.js';
  const wrap=limit=>compactHint('Prior check: '+command,{command},limit);
  assert.equal(wrap(3),undefined);
  assert.notEqual(wrap(30).wrapped,wrap(30).wrapped);
  for(const id of ['one','two']){
    const {send,complete}=stream(root,id,wrap(30));
    complete();assert.equal(library(root).length,id==='one'?0:1);
    send.finish(true);
  }
  assert.equal(library(root)[0].command,command);
  assert.equal(library(root)[0].state,'ready');
  edit(root,library(root)[0].id,'mute');
  indexProject(root);
  return smartDecision(root,'Fix login').then(r=>assert.equal(r.ctx,undefined));
});
test('warnings and failures are never replaced by session references',()=>{
  const data='a'.repeat(520)+'\nWarning: disk pressure\n';
  const history=[];
  for(const ok of [true,true,false])assert.equal(reuse(history,data,ok).text,data);
});
test('offline setup infers a unique source, observes feedback, refreshes and respects budget',async t=>{
  const {root,put}=fixture(t);
  const info=prepare(root,[]);
  assert.equal(info.linked,1);
  const ask=async prompt=>(await smartDecision(root,prompt)).ctx;
  assert.ok((await ask('Fix sign in')).includes('login.js + login.test.js'));
  assert.match(await ask('Fix login credentials'),/login.test.js/);
  for(const p of ['Fix login artwork','Fix login missing.css','Explain login','Do not fix login'])assert.equal(await ask(p),undefined,p);
  budget(root,0);assert.equal(await ask('Fix login'),undefined);budget(root,65);
  put('login.test.js','// stale');
  assert.equal(await ask('Fix login'),undefined);
  assert.equal(await ask('Fix login'),undefined);
  put('login.test.js',"require('./login')");
  put('alt/login.js');put('alt/login.test.js',"require('./login')");
  indexProject(root);assert.equal(await ask('Fix login'),undefined);
  assert.equal(library(root).length,0);
});
test('documentation can identify a test before training without storing raw text',async t=>{
  const {root,put}=fixture(t);
  put('login.js','/** Validate customer credentials */');
  indexProject(root);
  assert.match((await smartDecision(root,'Fix validate customer credentials')).ctx,/login.test.js/);
  assert.doesNotMatch(fs.readFileSync(path.join(root,'.repostride/project.json'),'utf8'),/credentials|Validate/);
  put('login.js','/** Send notification */');
  assert.equal((await smartDecision(root,'Fix validate customer credentials')).ctx,undefined);
});
test('Git discovery is automatic at setup and optional, independent from explicit chat discovery',t=>{
  const {root,put,cli}=fixture(t);
  const git=(...args)=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgSign=false','-c','core.hooksPath=.no-hooks',...args],{cwd:root});
  git('init','-q');
  for(const i of [1,2]){
    put('login.js','// '+i);put('login.test.js',"require('./login') // "+i);
    git('add','login.js','login.test.js');git('commit','-qm','fix login');
    put('../cc/projects/a/'+i+'.jsonl',[
      {type:'assistant',message:{content:[{type:'tool_use',name:'Edit',input:{file_path:'login.js'}}]}},
      {type:'assistant',message:{content:[{type:'tool_use',name:'Bash',id:'a',input:{command:'node --test login.test.js'}}]}},
      {type:'user',message:{content:[{type:'tool_result',tool_use_id:'a',is_error:false,content:'PRIVATE'}]}}
    ].map(row=>JSON.stringify({...row,cwd:root,sessionId:'session-'+i})).join('\n'));
  }
  const report=cli('setup');
  assert.equal(report.project.repeatedPairs,1);
  assert.equal(report.history,undefined);
  assert.equal(fs.existsSync(path.join(root,'.repostride/history.json')),false);
  const second=cli('setup','--no-git','--history');
  assert.equal(second.project.git,false);
  assert.equal(second.history.links,1);
  assert.match(related(root,'login.js')[0].evidence.join(' '),/2 logs/);
  assert.equal(library(root).length,0);
});
test('UI displays indexed test candidates without promoting workflows',async t=>{
  const {root}=fixture(t);
  indexProject(root);
  const {server,url}=await serveMap(root);
  t.after(()=>server.close());
  const {project,items}=await (await fetch(url+'map')).json();
  assert.equal(project.links[0].source,'login.js');
  assert.equal(items.length,0);
  assert.match(await (await fetch(url)).text(),/Project test links/);
});
test('an unrelated object cannot borrow a documented verb',t=>{
  const {root,put}=fixture(t);
  put('login.js','/** Login customer accounts */');
  for(const id of ['a','b']){
    const {send,complete}=stream(root,id);complete();send.finish(true);
  }
  assert.equal(decision(root,'Fix login artwork').ctx,undefined);
  assert.ok(decision(root,'Fix login accounts').ctx);
});
