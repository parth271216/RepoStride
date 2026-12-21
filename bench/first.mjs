// Evaluate first-session test selection and misleading prompts without AI or an agent.
// An optional argument names another RepoStride source checkout for the same experiment.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
const base=process.argv[2]?pathToFileURL(path.resolve(process.argv[2],'bench/first.mjs')):import.meta.url;
const load=name=>import(new URL('../src/'+name+'.mjs',base));
const {indexProject}=await load('project');
const {smartDecision}=await load('semantic');
const {recorder}=await load('codex');
const {library}=await load('library');
const tasks=[
 ['resize','resize pictures','resize window'],
 ['rotate','rotate signing keys','rotate photo'],
 ['archive','archive old tickets','archive extraction'],
 ['merge','merge duplicate customer records','merge conflicts'],
 ['retry','retry failed deliveries','retry animation'],
 ['checkout','shopping cart payment','checkout branch'],
 ['refresh','refresh session credentials','refresh webpage'],
 ['format','format calendar dates','format drive'],
 ['import','import customer contact records','import syntax'],
 ['sync','sync calendar events','sync audio']
];
const root=fs.mkdtempSync(path.join(os.tmpdir(),'repostride-first-'));
const results=[];
try{
 for(const [name,doc] of tasks){
   fs.writeFileSync(path.join(root,name+'.js'),'/** '+doc+' */\nmodule.exports=()=>true');
   fs.writeFileSync(path.join(root,name+'.test.js'),"require('./"+name+"')");
 }
 indexProject(root);
 for(const phase of ['first','failed','learned']){
   if(phase!=='first')for(const [name] of tasks)for(const n of [1,2]){
     const send=recorder(root);
     send({type:'thread.started',thread_id:phase+name+n});send({type:'turn.started'});
     send({type:'item.completed',item:{type:'file_change',status:'completed',changes:[{kind:'update',path:name+'.js'}]}});
     send({type:'item.completed',item:{type:'command_execution',command:'node --test '+name+'.test.js',exit_code:0,aggregated_output:'# pass 1\n# fail 0'}});
     send({type:'turn.'+(phase==='failed'?'failed':'completed')});
   }
   const ready=library(root).filter(row=>row.state==='ready').length;
   const counts={};
   for(const [name,doc,conflict] of tasks){
     for(const [query,expected] of [[name,name],[doc,name],[conflict,null]]){
       const prompt='Fix '+query;
       const {ctx}=await smartDecision(root,prompt);
       const actual=ctx?ctx.match(/(\w+)\.test\.js/)?.[1]||'?':null;
       const outcome=actual===expected?expected?'hit':'silent':actual?'wrong':'miss';
       results.push({phase,prompt,expected,actual,outcome});
       counts[outcome]=(counts[outcome]||0)+1;
     }
   }
   console.error(phase,{ready,counts});
 }
 console.log(JSON.stringify(results,null,2));
}finally{fs.rmSync(root,{recursive:true,force:true})}
