import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';

// Same checkout contents, log fixtures and explicit scan for both versions.
// Deliberately use nonmatching test names with no static import edge.
const base=process.argv[2]?pathToFileURL(path.resolve(process.argv[2],'package.json')):new URL('../package.json',import.meta.url);
const {version}=JSON.parse(fs.readFileSync(base));
const load=n=>import(new URL('src/'+n+'.mjs',base));
const {indexProject}=await load('project'),{discoverHistory}=await load('history'),{assist}=await load('planner');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'history-bench-'));
const root=path.join(dir,'one','shop'),other=path.join(dir,'two','shop');
const env={CLAUDE_CONFIG_DIR:path.join(dir,'cc'),CODEX_HOME:path.join(dir,'cx')};
const cc=path.join(env.CLAUDE_CONFIG_DIR,'projects','two-shop'),cx=path.join(env.CODEX_HOME,'sessions');
const rows=[];
function seed(name,n,id,flags={}){
  const cwd=flags.foreign?other:root,cmd='node --test case'+n+'.test.js';
  const pass='# pass 1\n# fail 0\n',failed=!!flags.failed;
  const source=name+'.js',codex=n%2===0;
  const items=codex?[{type:'session_meta',payload:{cwd,id}},...[
    {type:'message',role:'user',content:[{type:'input_text',text:'Fix '+name}]},
    {type:'custom_tool_call',name:'apply_patch',call_id:'a',input:'*** Update File: '+source},
    {type:'custom_tool_call_output',call_id:'a',output:'Process exited with code 0\n'},
    {type:'function_call',name:'exec_command',arguments:JSON.stringify({cmd}),call_id:'b'},
    {type:'function_call_output',call_id:'b',output:'Process exited with code '+Number(failed)+'\n'+pass}
  ].map(payload=>({type:'response_item',payload}))]:[
    {type:'tool_use',id:'a',name:'Edit',input:{file_path:source}},
    {type:'tool_result',tool_use_id:'a',is_error:false},
    {type:'tool_use',id:'b',name:'Bash',input:{command:cmd}},
    {type:'tool_result',tool_use_id:'b',is_error:failed,content:pass}
  ].map(part=>({cwd,sessionId:id,type:part.type==='tool_use'?'assistant':'user',message:{content:[part]}}));
  if(flags.missing)items.pop();
  fs.writeFileSync(path.join(codex?cx:cc,id+'.jsonl'),items.map(r=>JSON.stringify(r)).join('\n'));
}
try{
  for(const d of [root,other,cc,cx])fs.mkdirSync(d,{recursive:true});
  const names=['login','delivery','refund','invoice','shipping','coupon','currency','payment','address','profile','cart','receipt',
    'foreign','broken','missing','single','expired','choice'];
  for(const [i,name] of names.entries()){
    fs.writeFileSync(path.join(root,name+'.js'),'// '+name);
    fs.writeFileSync(path.join(root,'case'+i+'.test.js'),'// opaque integration check');
    const flags={foreign:i===12,failed:i===13,missing:i===14};
    seed(name,i,'a'+i,flags);
    if(i!==15)seed(name,i,'b'+i,flags);
  }
  fs.writeFileSync(path.join(root,'case18.test.js'),'// alternative check');
  seed('choice',18,'a18');seed('choice',18,'b18');
  indexProject(root);
  const scan=()=>discoverHistory(root,true,env);
  const first=scan(),again=scan();
  fs.writeFileSync(path.join(root,'expired.js'),'// edited after scan');
  async function probe(group,prompt,wanted){
    const {ctx='',test}=await assist(root,prompt);
    rows.push({group,prompt,wanted,ctx,ok:wanted?!!ctx&&test===wanted:!ctx});
  }
  for(const [i,name] of names.slice(0,12).entries()){
    await probe('path','Fix '+name+'.js','case'+i+'.test.js');
    await probe('module','Repair '+name,'case'+i+'.test.js');
    await probe('restricted','Fix '+name+'.js without running tests','');
  }
  for(const name of names.slice(12))await probe('unsupported','Fix '+name+'.js','');
  const summary={};
  for(const group of new Set(rows.map(r=>r.group))){
    const g=rows.filter(r=>r.group===group);
    summary[group]={correct:g.filter(r=>r.ok).length,total:g.length};
  }
  console.log(JSON.stringify({version,summary,routines:first.routines?.length||0,
    rescan:again.stats,estimatedHintTokens:rows.reduce((s,r)=>s+Math.ceil(Buffer.byteLength(r.ctx)/4),0),rows},null,2));
}finally{fs.rmSync(dir,{recursive:true,force:true})}
