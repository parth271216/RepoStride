import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {recorder} from './codex.mjs';
import {decision,library} from './library.mjs';
import {available} from './engine.mjs';
import {discoverHistory,historyHint} from './history.mjs';

export function tour(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'repostride-tour-'));
  try{
    const write=(file,data)=>fs.writeFileSync(path.join(root,file),data);
    const recall=()=>decision(root,'Update postage',available);
    // Both history roots point into this disposable demo.
    const local={CODEX_HOME:path.join(root,'mock-codex'),CLAUDE_CONFIG_DIR:path.join(root,'mock-claude')};
    const folder=path.join(local.CLAUDE_CONFIG_DIR,'projects','demo');
    fs.mkdirSync(folder,{recursive:true});
    write('shipping.test.cjs',"const test=require('node:test');test('price',()=>require('node:assert').ok(require('./shipping.js')>0));");
    console.log('Offline demo · simulated edits and two real local test runs');
    for(const n of [1,2]){
      write('shipping.js','module.exports='+n);
      const env={...process.env};
      delete env.NODE_TEST_CONTEXT;
      const check=spawnSync(process.execPath,['--test','--test-reporter=tap','shipping.test.cjs'],{cwd:root,env,encoding:'utf8'});
      if(check.status!==0)throw Error('Demo check failed');
      const transcript=[
        {type:'tool_use',id:'edit',name:'Edit',input:{file_path:'shipping.js'}},
        {type:'tool_result',tool_use_id:'edit',is_error:false},
        {type:'tool_use',id:'test',name:'Bash',input:{command:'node --test shipping.test.cjs'}},
        {type:'tool_result',tool_use_id:'test',is_error:false,content:check.stdout}
      ].map(block=>JSON.stringify({type:block.type==='tool_use'?'assistant':'user',
        cwd:root,sessionId:'sample-'+n,message:{content:[block]}})).join('\n');
      fs.writeFileSync(path.join(folder,n+'.jsonl'),transcript);
      const send=recorder(root,'Update shipping');
      send({type:'thread.started',thread_id:'demo-'+n});
      send({type:'turn.started'});
      send({type:'item.completed',item:{type:'file_change',status:'completed',changes:[{path:'shipping.js',kind:'update'}]}});
      send({type:'item.completed',item:{type:'command_execution',command:'node --test shipping.test.cjs',exit_code:0,aggregated_output:check.stdout}});
      send({type:'turn.completed'});
      console.log('Session '+n+' · test passed · '+library(root)[0]?.state);
      if(n===1&&recall().ctx)throw Error('Premature reminder');
    }
    const imported=discoverHistory(root,true,local);
    if(imported.routines[0]?.support!==2)throw Error('Demo history unavailable');
    const sample=historyHint(root,'Fix shipping.js',24);
    console.log('Day one · two sample transcripts · '+(sample?.ctx||'review available'));
    console.log('Second scan · '+discoverHistory(root,false,local).stats.reused+' unchanged logs reused');
    const hint=recall();
    if(!hint.ctx)throw Error('Expected matching workflow');
    console.log('“Update postage” → '+hint.ctx+'\nReminder size ≈ '+hint.estimatedHint+' tokens (bytes / 4).');
    write('shipping.js','module.exports=3');
    if(recall().ctx||historyHint(root,'Fix shipping.js',24))throw Error('Unexpected stale reminder');
    console.log('File changed · reminder withheld. No AI account used.');
  }finally{fs.rmSync(root,{recursive:true,force:true})}
}
