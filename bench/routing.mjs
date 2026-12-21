import fs from 'node:fs';
import path from 'node:path';
import {capture,library,edit,semanticMode} from '../src/library.mjs';
import {observe} from '../src/procedures.mjs';
import {embed,smartDecision,closeModel} from '../src/semantic.mjs';
const examples=[
['head','first element of array','Fix getting the first item in a list'],
['last','final element of array','Fix returning the very end item in a list'],
['uniq','remove duplicate values','Fix deduplicating repeated entries'],
['compact','remove falsy array values','Fix removing false and zero entries from arrays'],
['chunk','divide arrays into groups','Fix splitting a list into batches of equal length'],
['mean','arithmetic average','Fix calculating the average of several numbers'],
['add','sum two numbers','Fix the result of adding a pair of numbers'],
['multiply','product of two numbers','Fix multiplication for negative decimals'],
['divide','quotient of two numbers','Fix division by zero'],
['reverse','invert array order','Fix flipping the order of the elements'],
['startsWith','string prefix match','Fix detecting a prefix at the beginning of text'],
['endsWith','string suffix match','Fix checking for a suffix on text'],
['trim','strip surrounding whitespace','Fix removing spaces from both sides of text'],
['trimStart','strip leading whitespace','Fix removing spaces at the beginning of text'],
['trimEnd','strip trailing whitespace','Fix removing spaces at the end of text'],
['kebabCase','lowercase words separated with dashes','Fix hyphenated lowercase formatting'],
['snakeCase','lowercase words separated with underscores','Fix making identifiers with underscores between terms'],
['flattenDeep','recursively flatten nested arrays','Fix unpacking every level of a nested list'],
['isEqual','deep structural equality comparison','Fix comparing objects with identical nested properties'],
['toNumber','numeric conversion of strings','Fix converting decimal strings into numbers']
];
const controls=['Fix login redirect','Fix payment retries','Update the shipping labels','Fix user profile avatar','Repair admin dashboard','Fix password reset flow','Fix browser cache invalidation','Fix Windows line endings','Fix the product review form','Fix cart discounts','Update the order confirmation email','Fix the map of nearby stores','Fix last login timestamp','Fix the head of the HTML document','Fix the add to cart button','Fix a divide between two panels','Fix database connection timeouts','Update search ranking','Fix duplicate subscription charges','Explain how removing spaces works'];
const read=p=>fs.readFileSync(p,'utf8');
const cases=JSON.parse(read(new URL('./routes.json',import.meta.url)));
const root=fs.mkdtempSync(path.resolve('pool-'));
const put=(file,data)=>fs.writeFileSync(path.join(root,file),data);
for(const c of cases){put(c.name+'.js',read(path.join(process.argv[2]||'node_modules/lodash',c.name+'.js')));put(c.name+'.test.js',c.test)}
const names={};
for(const {name} of cases)for(const n of [1,2]){
 const row={session_id:name+'-'+n,turn_id:'1'};
 capture(root,{...row,tool_name:'Edit',tool_input:{file_path:name+'.js'}},null,true);
 capture(root,row,observe(root,'node --test '+name+'.test.js','# pass 1\n# fail 0',true),true);
}
for(const item of library(root))names[item.id]=item.writes[0].slice(0,-3);
console.log(Object.keys(names).length,'procedures');
const result=[];
async function run(key,items){
 const stats={};
 for(const [target,query] of items){
   const start=performance.now(),r=await smartDecision(root,query),ms=Math.round(performance.now()-start);
   const actual=r.ctx?names[r.id]:null;
   const outcome=actual===target?target?'correct':'silent':actual?'wrong':'miss';
   stats[outcome]=(stats[outcome]||0)+1;
   result.push({key,target,query,actual,outcome,ms,reason:r.reason});
 }
 console.log(key,stats);
}
try{
 await run('named',cases.map(c=>[c.name,'Fix '+c.name]));
 await run('description',examples.map(([n,,q])=>[n,q]));
 await run('control',controls.map(q=>[null,q]));
 if(process.argv.includes('--model')){semanticMode(root,'on');
 for(const [name,phrase] of examples)edit(root,Object.keys(names).find(k=>names[k]===name),'teach',phrase,await embed(phrase));
 await run('taught+model',examples.map(([n,,q])=>[n,q]));
 await run('control+taught+model',controls.map(q=>[null,q]));
 semanticMode(root,'off');
 await run('taught',examples.map(([n,,q])=>[n,q]));
 await run('control+taught',controls.map(q=>[null,q]));
}
 if(process.argv[3]&&process.argv[3]!=='--model')fs.writeFileSync(process.argv[3],JSON.stringify(result,null,2),{flag:'wx'});
}finally{await closeModel();fs.rmSync(root,{force:true,recursive:true})}
