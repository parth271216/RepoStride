// Independent domains, fixed prompts. All scenarios use simulated session events.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const load=name=>import(new URL('../src/'+name+'.mjs',process.argv[2]?pathToFileURL(path.resolve(process.argv[2],'bench/contrast.mjs')):import.meta.url));
const {capture,decision,semanticMode,indexProfiles}=await load('library'),{observe}=await load('procedures');
const {embed,smartDecision,closeModel}=await load('semantic');
const model=process.argv.includes('--model');
const tasks=[
 ['redact','Mask personal details in audit events','hide private information in the audit trail','mask personal details in the audit log','redact the logo color'],
 ['rotate','Rotate signing keys before expiration','rolling over signature keys before expiry','rotating signing keys at expiry','rotate a landscape photograph'],
 ['resize','Resize uploaded profile pictures','resize a user avatar','change the size of profile photos','resize the terminal window'],
 ['paginate','Split catalog results across pages','pagination of the product list','splitting catalog results into pages','paginate a PDF report'],
 ['restoreBackup','Restore a database from a snapshot','recovering a database using a backup','restoring database snapshots','restore focus to a button'],
 ['merge','Combine duplicate customer records','merging two customer profiles','combine repeated customer records','merge a Git feature branch'],
 ['invoice','Generate PDF invoices for completed purchases','PDF receipt generation for paid orders','create invoices for purchases','invoice page font color'],
 ['throttle','Limit request rates per client','rate limiting for API callers','limits on client request rates','throttle a video player'],
 ['reconcile','Compare bank transfers with ledger entries','reconciliation of ledger and bank transactions','comparing bank transfers and ledger entries','reconcile the navigation menu'],
 ['bookmark','Save the current playback position','remembering where playback stopped','saving playback position','bookmark a web page'],
 ['archive','Move inactive tickets to cold storage','archiving old support tickets','moving inactive tickets into cold storage','archive extraction errors'],
 ['retry','Schedule another delivery attempt after a timeout','delayed retries for timed out deliveries','schedule delivery attempts after timeouts','retry button style']
];
const root=fs.mkdtempSync(path.join(os.tmpdir(),'repostride-contrast-'));
const results=[];
try{
 for(const [name,desc] of tasks){
  fs.writeFileSync(path.join(root,name+'.js'),'/** '+desc+' */\nmodule.exports=()=>true;');
  fs.writeFileSync(path.join(root,name+'.test.js'),"require('./"+name+"')");
  for(const n of [1,2]){
   const row={session_id:name+n,turn_id:'1'};
   capture(root,{...row,tool_name:'Edit',tool_input:{file_path:name+'.js'}},null,true);
   capture(root,row,observe(root,'node --test '+name+'.test.js','# pass 1\n# fail 0',true),true);
  }
 }
 if(model){
   semanticMode(root,'auto');
   await indexProfiles(root,embed);
 }
 for(const [name,,a,b,c] of tasks){
  for(const [expected,q] of [[name,a],[name,b],[null,c],[null,'Do not fix '+name],[null,'Explain how to fix '+name],[null,'Fix '+name+' missing.css']]){
   const prompt=/^(Fix |Explain|Do )/.test(q)?q:'Fix '+q;
   const r=model?await smartDecision(root,prompt):decision(root,prompt,()=>true);
   const actual=r.ctx?r.ctx.match(/node --test (\w+)\.test\.js/)?.[1]||'?':null;
   results.push({prompt,expected,actual,result:actual===expected?expected?'hit':'silent':actual?'wrong':'miss'});
  }
 }
 const counts={};
 for(const r of results)counts[r.result]=(counts[r.result]||0)+1;
 console.log(JSON.stringify({counts,results},null,2));
}finally{await closeModel();fs.rmSync(root,{recursive:true,force:true})}
