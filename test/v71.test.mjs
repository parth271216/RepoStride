import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {capture,decision,library,downstream,indexProfiles,semanticMode,semanticRecords,recordOutcome,edit,budget} from '../src/library.mjs';
import {plan,fitPlan} from '../src/planner.mjs';
import {observe} from '../src/procedures.mjs';
import {presentation} from '../src/evidence.mjs';

function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'r71-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const put=(file,data)=>fs.writeFileSync(path.join(root,file),data);
 function train(name,body='const x=1;',check=name){
   put(name+'.js',body);
   put(check+'.test.js',"require('./"+name+"')");
   for(const n of [1,2]){
     const row={session_id:name+n,turn_id:'1'};
     capture(root,{...row,tool_name:'Edit',tool_input:{file_path:name+'.js'}},null,true);
     capture(root,row,observe(root,'node --test '+check+'.test.js','# pass 1\n# fail 0',true),true);
   }
   return library(root).find(s=>s.command==='node --test '+check+'.test.js').id;
 }
 const cli=(...args)=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('../bin/repostride.mjs',import.meta.url)),...args],{cwd:root,encoding:'utf8'}));
 return {root,train,put,cli};
}
test('corroborated test names give a check-only pointer, UI collisions stay quiet',t=>{
 const {root,train}=fixture(t);
 train('index','const duration=ms=>ms/60000;','minutes');
 const r=decision(root,'Fix minutes conversion for 90 seconds');
 assert.equal(r.ctx,'Prior check: node --test minutes.test.js');
 assert.equal(r.level,'check');
 assert.equal(decision(root,'Fix the minutes button on the timer page').ctx,undefined);
 assert.equal(decision(root,'Fix minutes of the committee meeting').ctx,undefined);
});
test('descriptions of incorrect output allow hints, instructions to avoid edits do not',t=>{
 const {root,train}=fixture(t);train('takeRight');
 assert.ok(decision(root,'Fix takeRight. With no arguments it returns two instead of one.').ctx);
 for(const q of ['Do not fix takeRight','Fix takeRight. No edits.','Fix takeRight. Explain instead of editing.','Fix takeRight. Only describe it.','Fix takeRight. Never change any files.'])
   assert.equal(decision(root,q).ctx,undefined,q);
});
test('only final newlines may change in source, never tests or dependencies',t=>{
 const {root,train,put}=fixture(t);
 put('dep.js','const a=1;');
 const src="import './dep.js';\nconst amount=2;";
 train('amount',src);
 const ready=()=>library(root)[0].state;
 put('amount.js',src+'\r\n');assert.equal(ready(),'ready');
 put('amount.js',src.replace('2','3'));assert.equal(ready(),'changed');
 put('amount.js',src);put('dep.js','const a=1;\n');assert.equal(ready(),'changed');
 put('dep.js','const a=1;');put('amount.test.js',"require('./amount')\n");assert.equal(ready(),'changed');
 assert.equal(presentation('a.js',Buffer.from('x\\\n')),undefined);
});
test('reject blocks one topic, not other requests, and does not store raw words',t=>{
 const {root,train,cli}=fixture(t);const id=train('invoice');
 const q='Fix invoice zebraprivate';
 assert.ok(decision(root,q).ctx);
 assert.ok(cli('reject',id,q).suppressed);
 assert.equal(decision(root,q).ctx,undefined);
 assert.ok(decision(root,'Fix invoice').ctx);
 assert.doesNotMatch(fs.readFileSync(path.join(root,'.repostride',id+'.skill'),'utf8'),/zebraprivate/);
 edit(root,id,'helpful');assert.ok(decision(root,q).ctx);
});
test('failure history is scoped to a repeated request, and helpful resets it',t=>{
 const {root,train}=fixture(t);const id=train('invoice');
 const q='Fix invoice totals';
 for(const text of ['Fix invoice receipt',q])recordOutcome(root,id,text,'failed');
 assert.doesNotMatch(decision(root,q).reason,/negative feedback/);
 recordOutcome(root,id,q,'failed');
 assert.match(decision(root,q).reason,/negative feedback/);
 edit(root,id,'helpful');assert.ok(decision(root,q).ctx);
});
test('unused hints lower budget, then explicit success restores it',t=>{
 const {root,train}=fixture(t);const id=train('shipping');
 for(let n=0;n<3;n++)recordOutcome(root,id,'Fix postage','unused');
 assert.match(decision(root,'Fix postage').reason,/unused/);
 recordOutcome(root,id,'Fix shipping','passed');
 assert.ok(decision(root,'Fix postage').ctx);
 budget(root,2);assert.equal(decision(root,'Fix shipping').ctx,undefined);
});
test('profile indexing requires opt-in, does not store descriptions or use stale routes',async t=>{
 const {root,train,put}=fixture(t);
 const id=train('notify','/** Monorail departure news */');
 const vector=async text=>{assert.match(text,/Monorail/);return Array(384).fill(.01)};
 await assert.rejects(indexProfiles(root,vector));
 semanticMode(root,'auto');
 assert.equal((await indexProfiles(root,vector)).indexed,1);
 assert.equal(semanticRecords(root,'update trains').records[0].profile.length,384);
 assert.doesNotMatch(fs.readFileSync(path.join(root,'.repostride',id+'.skill'),'utf8'),/Monorail/i);
 put('notify.js','const x=9');
 assert.equal((await indexProfiles(root,vector)).indexed,0);
 assert.equal(decision(root,'Fix train service',undefined,[{id,score:.99,match:'semantic-profile'}]).ctx,undefined);
 edit(root,id,'unlearn');assert.equal(semanticRecords(root,'update trains').records.length,0);
});
test('graph inspection returns shortest verified consumer paths and respects muting',t=>{
 const {root,train,cli}=fixture(t);
 const id=train('tax'),b=train('checkout',"import './tax.js'");
 train('invoice',"import './checkout.js'");
 const report=cli('inspect',id);
 assert.equal(report.downstream.length,2);
 assert.ok(report.downstream.every(x=>x.via[0]==='tax.js'));
 assert.equal(plan(root,'Fix checkout').links[0].file,'tax.js');
 edit(root,b,'mute');assert.ok(downstream(library(root),id).every(r=>r.id!==b));
});
test('compressed plan preserves both complete checks or declines to send',t=>{
 const {root,train}=fixture(t);train('tax');train('invoice');
 const p=plan(root,'Fix tax then repair invoice');
 const r=fitPlan(p,21);
 assert.equal(r.level,'check');
 assert.match(r.ctx,/node --test tax.test.js.*node --test invoice.test.js/);
 assert.equal(fitPlan(p,4).ctx,undefined);
});

test('shared verbs need supporting evidence for UI components',t=>{
 const {root,train}=fixture(t);
 train('resize','/** Resize a picture */');
 assert.equal(decision(root,'Repair resize the panel').ctx,undefined);
 assert.ok(decision(root,'Repair resize.js').ctx);
 train('sidebar','/** Resize the sidebar */');
 assert.match(decision(root,'Fix resize the sidebar').ctx,/sidebar.test.js/);
});
test('older vocabulary is refreshed only for unchanged source files',t=>{
 const {root,train,put}=fixture(t);
 const id=train('notify','/** Send parcel delivery emails */');
 const f=path.join(root,'.repostride',id+'.skill'),old=JSON.parse(fs.readFileSync(f));
 delete old.docSchema;old.docKeys=[];
 fs.writeFileSync(f,JSON.stringify(old));
 assert.ok(decision(root,'Fix sending parcel delivery emails').ctx);
 put('notify.js','/** Send parcel delivery emails */\nconst x=1');
 assert.equal(decision(root,'Fix sending parcel delivery emails').ctx,undefined);
});
