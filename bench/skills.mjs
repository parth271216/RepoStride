// Same synthetic project, history, prompts and scoring for either checkout.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const base=process.argv[2]?pathToFileURL(path.resolve(process.argv[2],'package.json')):new URL('../package.json',import.meta.url);
const {version}=JSON.parse(fs.readFileSync(base));
const load=name=>import(new URL('src/'+name+'.mjs',base));
const {capture}=await load('library'),{observe}=await load('procedures'),{assist}=await load('planner');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'repostride-skills-'));
const write=(name,text)=>fs.writeFileSync(path.join(root,name),text);
function learn(session_id,name){
  const row={session_id,turn_id:'1'};
  capture(root,{...row,tool_name:'Edit',tool_input:{file_path:name+'.js'}},null,true);
  capture(root,row,observe(root,'node --test '+name+'.test.js','# pass 1\n# fail 0',true),true);
}
try{
  const modules=[['tax'],['invoice','tax'],['mail','invoice'],['palette'],['render','palette'],
    ['message',null,'Send customer email'],['ledger','message','Calculate account balance'],['cart'],['billing']];
  for(const [name,dep,doc=''] of modules){
    write(name+'.js','/** '+doc+' */\n'+(dep?"require('./"+dep+"')":''));
    write(name+'.test.js',"require('./"+name+"')");
  }
  for(const n of [1,2]){
    for(const [name] of modules.slice(0,-2))learn(name+n,name);
    learn('shop'+n,'cart');learn('shop'+n,'billing');
  }
  const rows=[];
  async function run(group,task,expected=''){
    const {ctx=''}=await assist(root,task);
    const normalized=ctx.startsWith('Checks (node --test): ')?ctx.slice('Checks (node --test): '.length)
      .split(/ → |, /).map(file=>'node --test '+file).join(' → '):ctx;
    const actual=Array.from(normalized.matchAll(/node --test (\w+)\.test\.js/g),m=>m[1]).join(' ');
    const ok=expected?expected===actual:!ctx;
    rows.push({group,task,expected,actual,ctx,ok,estimated:Math.ceil(Buffer.byteLength(ctx)/4)});
  }
  for(const [q,checks] of [
    ['Fix tax and invoice','tax invoice'],['Update invoice plus tax','tax invoice'],
    ['Fix tax invoice','tax invoice'],['Fix invoice and mail','invoice mail'],
    ['Update mail, tax and invoice','tax invoice mail'],['Repair palette and render','palette render'],
    ['Fix render palette','palette render'],['Fix account balance and customer email','message ledger'],
    ['Update message and ledger','message ledger'],['Fix billing and cart','cart billing'],
    ['Update cart plus billing','cart billing'],['Fix cart billing','cart billing']
  ])await run('combined',q,checks);
  for(const q of ['Fix tax and palette','Fix message and cart','Fix billing and render',
    'Fix invoice and unicorn','Explain tax and invoice','Do not fix tax and invoice',
    'Fix tax or invoice','Fix tax but leave invoice alone','Fix the weather widget',
    'Fix ledger and palette','Fix mail and tax and billing','What is cart billing?'])await run('quiet',q);
  for(const name of ['tax','invoice','mail','palette','render','message','ledger','cart','billing'])
    await run('single','Fix '+name,name);
  for(const [q,checks] of [['Fix tax then update invoice','tax invoice'],['Fix palette then update render','palette render'],
    ['Fix message then update ledger','message ledger']])await run('explicit',q,checks);
  const summary={};
  for(const group of new Set(rows.map(r=>r.group))){
    const g=rows.filter(r=>r.group===group);
    summary[group]={correct:g.filter(r=>r.ok).length,total:g.length,estimatedHintTokens:g.reduce((n,r)=>n+r.estimated,0)};
  }
  console.log(JSON.stringify({version,summary,rows},null,2));
}finally{fs.rmSync(root,{recursive:true,force:true})}
