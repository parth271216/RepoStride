import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {capture,library,decision,edit,budget,stats,metric} from '../src/library.mjs';
import {observe} from '../src/procedures.mjs';
import {indexProject,importSession,related} from '../src/project.mjs';
import {smartDecision} from '../src/semantic.mjs';
import {focus} from '../src/query.mjs';
import {dashboard} from '../src/dashboard.mjs';
import {hook} from '../src/engine.mjs';
import {config} from '../src/library.mjs';

function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'r6-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 function put(file,body=''){
   const f=path.join(root,file);
   fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,body);
   return f;
 }
 function learn(name,body=''){
   put(name+'.js',body);put(name+'.test.js',"require('./"+name+"')");
   for(const n of [1,2]){
     const row={session_id:name+n,turn_id:'t'};
     capture(root,{...row,tool_name:'Edit',tool_input:{file_path:name+'.js'}},null,true);
     capture(root,row,observe(root,'node --test '+name+'.test.js','# pass 1\n# fail 0',true),true);
   }
   return library(root).find(a=>a.writes.includes(name+'.js')).id;
 }
 const cli=(...args)=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('../bin/repostride.mjs',import.meta.url)),...args],{cwd:root,encoding:'utf8'}));
 return {root,learn,put,cli};
}
test('preserve full symbols, including short and ignored words',t=>{
 const {root,learn}=fixture(t);
 for(const name of ['take','takeRight','isNaN','add','indexOf','gt'])learn(name);
 for(const name of ['takeRight','isNaN','add','indexOf','gt'])assert.ok(decision(root,'Fix '+name).ctx.includes(name+'.js'));
});
test('a changed, muted or failed named target cannot fall back to its prefix',t=>{
 const {root,learn,put}=fixture(t);
 learn('take');const id=learn('takeRight');
 edit(root,id,'mute');assert.equal(decision(root,'Fix takeRight').ctx,undefined);
 edit(root,id,'enable');put('takeRight.js','// changed');
 assert.equal(decision(root,'Repair takeRight for the documented examples.').ctx,undefined);
 capture(root,{session_id:'fail',turn_id:'1'},observe(root,'node --test takeRight.test.js','# pass 0\n# fail 1',false),false);
 assert.equal(decision(root,'Fix takeRight').ctx,undefined);
});
test('single overlapping word in unrelated prose does not trigger edits',t=>{
 const {root,learn}=fixture(t);
 for(const n of ['map','head','orderBy','divide'])learn(n);
 for(const task of ['Fix the map of nearby stores','Update the order confirmation email','Fix the head of the HTML document','Fix a divide between two panels'])assert.equal(decision(root,task).ctx,undefined);
});
test('one supplied source gets only the missing command',t=>{
 const {root,learn}=fixture(t);learn('discount');
 assert.equal(decision(root,'Fix discount.js').ctx,'Prior check: node --test discount.test.js');
 assert.equal(decision(root,'Fix discount.js and run node --test discount.test.js').ctx,undefined);
});
test('documentation topics help without copying private comments',t=>{
 const {root,learn}=fixture(t);learn('archive','/** Store encrypted receipts. */\n// confidential');
 assert.match(decision(root,'Fix saving encrypted receipts').ctx,/archive\.js/);
 const raw=fs.readFileSync(path.join(root,'.repostride',library(root)[0].id+'.skill'),'utf8');
 assert.doesNotMatch(raw,/encrypted|confidential/);
});
test('long task focus keeps the request and full prompt vetoes still apply',t=>{
 const {root,learn}=fixture(t);learn('shipping');
 const text='Background. '.repeat(18)+'Fix shipping. Use the matching test.';
 assert.equal(focus(text),'Fix shipping.');
 assert.equal(decision(root,text+' Never edit shipping.').ctx,undefined);
});
test('offline discovery works before setup and the release has no mode switch',t=>{
 const {put,cli}=fixture(t);
 put('src/tax.ts','export const n=1');put('test/tax.test.ts',"import {n} from '../src/tax';");
 assert.equal(cli('scan').links,1);
 assert.equal(cli('related','src/tax.ts')[0].verified,false);
 assert.match(cli('decide','Repair src/tax.ts').ctx,/Unverified/);
 assert.equal(cli('semantic','status').enabled,false);
 assert.throws(()=>cli('mode','lightweight'));
});
test('day-one hints need a current direct import and matching name, respect budget and stale evidence',async t=>{
 const {root,put,learn}=fixture(t);
 put('fee.js');put('fee.test.js');
 indexProject(root);
 const ask=async()=> (await smartDecision(root,'Fix fee.js')).ctx;
 assert.equal(await ask(),undefined);
 put('fee.test.js',"require('./fee')");indexProject(root);
 assert.match(await ask(),/Unverified/);
 budget(root,0);assert.equal(await ask(),undefined);budget(root,65);
 put('fee.js','// change');assert.equal(await ask(),undefined);
 const id=learn('fee');indexProject(root);edit(root,id,'mute');
 assert.equal(await ask(),undefined);
});
test('indirect links and python imports are searchable without executing files',t=>{
 const {root,put}=fixture(t);
 put('src/core.py','raise RuntimeError()');put('src/view.py','from core import calc');
 put('tests/test_http.py','import view');
 indexProject(root);
 assert.ok(related(root,'src/core.py')[0].evidence.includes('indirect import'));
 assert.ok(related(root,'src/view.py')[0].direct);
 assert.deepEqual(related(root,'../core.py'),[]);
});
test('Git co-edits require explicit consent and cannot unlock hints',async t=>{
 const {root,put}=fixture(t);
 const git=(...args)=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgSign=false','-c','core.hooksPath=.no-hooks',...args],{cwd:root});
 git('init','-q');
 for(const s of ['a','b']){put('src/rate.js',s);put('test/night.test.js',s);git('add','src','test');git('commit','-qm','fixture')}
 indexProject(root);
 assert.deepEqual(related(root,'src/rate.js'),[]);
 indexProject(root,true);
 assert.equal(related(root,'src/rate.js')[0].history,2);
 assert.equal((await smartDecision(root,'Fix src/rate.js')).ctx,undefined);
});
test('Codex import is preview-first, constrained to current project and review only',async t=>{
 const {root,put}=fixture(t);
 put('tax.js');put('tax.test.js',"require('./tax')");
 const f=put('session.jsonl',[{type:'turn.started'},{type:'item.completed',item:{type:'file_change',status:'completed',changes:[{kind:'update',path:'tax.js'}]}},{type:'item.completed',item:{type:'command_execution',command:'node --test tax.test.js',aggregated_output:'PRIVATE_LOG',exit_code:0}},{type:'turn.completed'}].map(x=>JSON.stringify(x)).join('\n'));
 assert.equal(importSession(root,f).links.length,1);
 assert.equal(fs.existsSync(path.join(root,'.repostride')),false);
 assert.equal(importSession(root,f,true).saved,true);
 assert.doesNotMatch(fs.readFileSync(path.join(root,'.repostride','import.json'),'utf8'),/PRIVATE_LOG/);
 assert.equal(related(root,'tax.js')[0].verified,false);
 assert.equal((await smartDecision(root,'Fix tax.js')).ctx,undefined);
});
test('actual usage is isolated from estimated text savings',t=>{
 const {root}=fixture(t);
 metric(root,{session_id:'1'},'turn',0,0,{input:124,cached:80,output:10,commands:3});
 const s=stats(root);
 assert.equal(s[0].estimatedNetTokens,0);
 assert.match(dashboard([],[],s,false),/134 total tokens/);
});
test('a second-level dependency change suppresses an old workflow',t=>{
 const {root,put,learn}=fixture(t);
 put('base.js','exports.tax=1');put('rates.js',"module.exports=require('./base')");
 learn('cart',"module.exports=require('./rates')");
 assert.ok(decision(root,'Fix cart').ctx);
 put('base.js','exports.tax=2');
 assert.equal(decision(root,'Fix cart').ctx,undefined);
});
test('Claude optimization is task scoped and a repeated successful check can refresh',t=>{
 const {root,put}=fixture(t);
 put('calc.test.js');config(root,'on');
 const fire=(event,props={})=>hook({session_id:'a',hook_event_name:event,...props},root,'claude');
 const stdout='ok 1 - check\n'+'details here '.repeat(53)+'\n# pass 1\n# fail 0';
 const run=i=>fire('PostToolUse',{tool_name:'Bash',tool_use_id:i,tool_input:{command:'node --test calc.test.js'},tool_response:{stdout,stderr:'',interrupted:false,exit_code:0}});
 assert.deepEqual(fire('SessionStart'),{});
 fire('UserPromptSubmit',{prompt:'fix calc'});
 assert.deepEqual(run('one'),{});
 assert.match(run('two').hookSpecificOutput.updatedToolOutput.stdout,/Identical stdout/);
 assert.deepEqual(run('refresh'),{});
 fire('PreCompact');
 assert.deepEqual(run('new'),{});
});
