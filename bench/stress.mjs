// Template variations measure sensitivity to phrasing. Count families, not independent users.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
const base=process.argv[2]?pathToFileURL(path.resolve(process.argv[2],'bench/stress.mjs')):import.meta.url;
const {capture,decision}=await import(new URL('../src/library.mjs',base));
const {observe}=await import(new URL('../src/procedures.mjs',base));
const tasks=[
 ['shipping','calculate shipping prices for orders','postage cost for an order','shipping news headlines'],
 ['catalog','search the product catalog for items','finding products in the catalogue','catalog of library books'],
 ['receipt','send an invoice by email','mail the customer a receipt','receipt icon size'],
 ['payments','process payments after checkout','billing after checkout','checkout branch command'],
 ['auth','verify login credentials','authentication when users sign in','login footer image'],
 ['export','export report files','downloading a report file','export button color'],
 ['resize','resize pictures for avatars','resizing profile photos','resize the sidebar'],
 ['indexer','index nested object keys','indexing keys of nested objects','index of the printed manual'],
 ['logger','save request logs','storing request log entries','log out of account'],
 ['retry','retry a request after a timeout','retries for timed out requests','retry button label'],
 ['cache','remove cached search results','deleting the search cache','cache icon tooltip'],
 ['sanitize','remove whitespace from text','removing spaces from strings','whitespace in stylesheet']
];
const forms=['Fix @','Repair @.','Please fix @.','Investigate @','Debug @','Correct @.','Resolve the issue with @.','Troubleshoot @','Improve @','Update @.'];
const root=fs.mkdtempSync(path.join(os.tmpdir(),'r71-stress-'));
const results=[];
try{
 for(const [name,docs] of tasks){
   fs.writeFileSync(path.join(root,name+'.js'),'/** '+docs+' */\nconst ok = true;');
   fs.writeFileSync(path.join(root,name+'.test.js'),"require('./"+name+"')");
   for(const n of [1,2]){
     const row={session_id:name+n,turn_id:'t'};
     capture(root,{...row,tool_name:'Edit',tool_input:{file_path:name+'.js'}},null,true);
     capture(root,row,observe(root,'node --test '+name+'.test.js','# pass 1\n# fail 0',true),true);
   }
 }
 for(const [name,a,b,negative] of tasks)for(const form of forms)for(const topic of [a,b,negative]){
   const prompt=form.replace('@',topic),expected=topic===negative?null:name;
   const r=decision(root,prompt,()=>true);
   const actual=r.ctx?r.ctx.match(/node --test (\w+)\.test\.js/)?.[1]||'?':null;
   results.push({prompt,expected,actual,outcome:actual===expected?expected?'hit':'silent':actual?'wrong':'miss'});
 }
 const counts={};
 for(const {outcome} of results)counts[outcome]=(counts[outcome]||0)+1;
 console.log(JSON.stringify({counts,results},null,2));
}finally{fs.rmSync(root,{recursive:true,force:true})}
