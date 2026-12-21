// Fresh fictional project. Both engines see the same files, events and requests.
// Use matching feedback only after collecting all cases.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {recorder} from '../src/codex.mjs';
import {smartDecision} from '../src/semantic.mjs';

const tasks=[
 ['tokens','Refresh an expired authorization grant.','Fix refresh of an expired grant'],
 ['checkout','Reserve inventory during a card purchase.','Fix inventory reservation when a customer buys something'],
 ['notify','Send an email when a parcel is delayed.','Fix sending delayed parcel emails'],
 ['archive','Store deleted projects for recovery.','Restore deleted project recovery'],
 ['policy','Restrict access to confidential records.','Fix access to confidential records'],
 ['render','Create thumbnails for profile images.','Repair thumbnail creation for uploaded pictures'],
 ['formatDate','Format a calendar date for a specific time zone.','Fix time zone handling in the calendar'],
 ['exportRows','Write spreadsheet columns in display order.','Fix spreadsheet column ordering'],
 ['retry','Schedule the next attempt after a network timeout.','Fix the next attempt after network timeout'],
 ['lookup','Search documents by author or title.','Fix document search by title'],
 ['transfer','Move funds between savings accounts.','Repair moving money between accounts'],
 ['release','Publish a package to the registry.','Fix publishing a package to the registry']
];
const controls=['Update release notes for documentation','Fix the checkout branch command','Fix the archive download icon',
 'Update the transfer progress bar','Fix a policy link in the footer','Fix the package delivery address',
 'Fix the image search dropdown','Update the email marketing page','Fix the retry button CSS',
 'Repair the title of the web page','Fix the shipping address form','Explain how to publish a package'];
const root=fs.mkdtempSync(path.join(os.tmpdir(),'repostride-six-pilot-'));
const results=[];
try{
 for(const [name,summary] of tasks){
  const file=name+'.js',test=name+'.test.js',command='node --test '+test;
  fs.writeFileSync(path.join(root,test),"const a=require('node:assert/strict');require('node:test')('check',()=>a.equal(require('./"+name+"')(2),4));");
  for(const n of [1,2]){
   fs.writeFileSync(path.join(root,file),'/** '+summary+' */\nmodule.exports=x=>x*2; // revision '+n);
   const r=spawnSync(process.execPath,['--test','--test-reporter=tap',test],{cwd:root,encoding:'utf8'});
   if(r.status!==0)throw Error('Fixture check failed');
   const send=recorder(root);
   send({type:'thread.started',thread_id:name+n});send({type:'turn.started'});
   send({type:'item.completed',item:{type:'file_change',status:'completed',changes:[{path:file,kind:'update'}]}});
   send({type:'item.completed',item:{type:'command_execution',command,exit_code:0,aggregated_output:r.stdout}});
   send({type:'turn.completed'});
  }
 }
 for(const [expected,,query] of [...tasks,...controls.map(q=>[null,null,q])]){
  const r=await smartDecision(root,query);
  const actual=r.ctx?r.ctx.match(/node --test (\w+)\.test\.js/)?.[1]||'unexpected':null;
  results.push({expected,query,actual,outcome:actual===expected?expected?'hit':'silence':actual?'wrong':'miss'});
 }
 const totals={};
 for(const {outcome} of results)totals[outcome]=(totals[outcome]||0)+1;
 console.log(JSON.stringify({totals,results},null,2));
}finally{fs.rmSync(root,{recursive:true,force:true})}
