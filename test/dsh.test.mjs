import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {apply} from '../src/dsh.mjs';
import {recorder} from '../src/codex.mjs';

test('Harness recall uses only the current session and verified, fresh memory', async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'stride-dsh-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  let tool;
  apply({on(){},tools:{register:x=>{tool=x}}});
  const lookup=cwd=>tool.execute({task:'Update postage',cwd:root},{agent:{session:{header:{cwd}}}});
  assert.equal(await lookup(undefined),'No session workspace.');
  const file=path.join(root,'shipping.js');
  fs.writeFileSync(path.join(root,'shipping.test.cjs'),'// test');
  for(const n of [1,2]){
    fs.writeFileSync(file,'module.exports='+n);
    const send=recorder(root,'Update shipping');
    send({type:'thread.started',thread_id:'demo-'+n});
    send({type:'turn.started'});
    send({type:'item.completed',item:{type:'file_change',status:'completed',changes:[{path:'shipping.js',kind:'update'}]}});
    send({type:'item.completed',item:{type:'command_execution',command:'node --test shipping.test.cjs',exit_code:0,aggregated_output:'# tests 1\n# pass 1\n# fail 0'}});
    send({type:'turn.completed'});
    if(n===1)assert.doesNotMatch(await lookup(root),/shipping/);
  }
  assert.match(await lookup(root),/shipping.test.cjs/);
  const other=path.join(root,'other');
  fs.mkdirSync(other);
  assert.doesNotMatch(await lookup(other),/shipping/);
  assert.deepEqual(fs.readdirSync(other),[]);
  fs.writeFileSync(file,'module.exports=3');
  assert.doesNotMatch(await lookup(root),/shipping/);
});


import {spawnSync} from 'node:child_process';

test('Harness event bridge counts independent completed sessions with real passing tests',async t=>{
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'stride-events-')));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const hooks={};
  let tool,remote=false;
  apply({workingDirectory:{get:()=>root,host:()=>remote?{}:undefined},
    on:(name,fn)=>{hooks[name]=fn},tools:{register:x=>{tool=x}}});
  fs.writeFileSync(path.join(root,'shipping.test.cjs'),
    "require('node:test')('price',()=>require('node:assert').ok(require('./shipping.js')>0))");
  const lookup=()=>tool.execute({task:'Update postage'},{agent:{session:{header:{cwd:root}}}});
  function run(id,n,flags={},end='completed'){
    const session={id,header:{cwd:root}};
    const emit=(type,data)=>hooks['session/event'](session,{type,data});
    const result=(name,args,value)=>hooks['tools/result']({agent:{session},name,arguments:args},{isError:false,value});
    emit('turn/start',{turn:n});
    emit('user/message',{source:{kind:'user'},content:[{type:'text',text:'Update shipping'}]});
    fs.writeFileSync(path.join(root,'shipping.js'),'module.exports='+n);
    result('str_replace_editor',{command:'str_replace',path:'shipping.js'},'edited');
    const env={...process.env};delete env.NODE_TEST_CONTEXT;
    const check=spawnSync(process.execPath,['--test','--test-reporter=tap','shipping.test.cjs'],{cwd:root,env,encoding:'utf8'});
    assert.equal(check.status,n<0?1:0);
    result('bash',{command:'node --test shipping.test.cjs'},{kind:'foreground',cwd:root,
      exitCode:check.status,stdout:{text:check.stdout},stderr:{text:check.stderr},...flags});
    emit('turn/end',{turn:n,reason:{kind:end}});
  }
  run('failed',-1);
  run('cancel',1,{},'aborted');
  run('other',2,{cwd:os.tmpdir()});
  run('job',3,{kind:'promoted'});
  run('first',4);
  run('first',5);
  assert.doesNotMatch(await lookup(),/shipping/);
  run('second',6);
  assert.match(await lookup(),/shipping.test.cjs/);
  remote=true;
  assert.doesNotMatch(await lookup(),/shipping/);
  remote=false;
  run('later',-2);
  assert.doesNotMatch(await lookup(),/shipping/);
});
