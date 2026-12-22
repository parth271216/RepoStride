import {version} from './version.mjs';
import {createInterface} from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import {budget} from './library.mjs';
import {assist} from './planner.mjs';

const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
const tools=[
  ['repostride_recall','Get a prior local coding workflow for a short task. Empty when uncertain.'],
  ['repostride_plan','Get a bounded plan from local workflows and their dependencies. Verify scope first.']
].map(([name,description])=>({name,description,
  inputSchema:{type:'object',properties:{task:{type:'string',minLength:1,maxLength:2000}},required:['task'],additionalProperties:false},
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}}));
export async function serve(root){
  if(!fs.lstatSync(path.join(root,'.repostride'),{throwIfNoEntry:false})?.isDirectory()||
    !fs.lstatSync(path.join(root,'.repostride','.gitignore'),{throwIfNoEntry:false})?.isFile())
    throw Error('Run repostride init in the project first');
  let state=0;
  const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
  for await(const line of lines){
    let id=null;
    const send=payload=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,...payload})+'\n');
    const error=(code,message)=>send({error:{code,message}});
    let msg;
    try{msg=JSON.parse(line)}catch{error(-32700,'Parse error');continue}
    if(msg?.jsonrpc!=='2.0'||typeof msg.method!=='string'){error(-32600,'Invalid request');continue}
    const {method,params}=msg;
    if(!('id' in msg)){
      if(state===1&&method==='notifications/initialized')state=2;
      continue;
    }
    if(typeof msg.id!=='string'&&!Number.isSafeInteger(msg.id)){error(-32600,'Invalid id');continue}
    id=msg.id;
    if(method==='ping'){send({result:{}});continue}
    if(method==='initialize'&&!state){
      state=1;
      send({result:{protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],
        capabilities:{tools:{}},serverInfo:{name:'repostride',version:version}}});
      continue;
    }
    if(state!==2){error(-32002,'Initialize first');continue}
    if(method==='tools/list'){send({result:{tools}});continue}
    if(method!=='tools/call'){error(-32601,'Method not found');continue}
    const task=params?.arguments?.task;
    if(!tools.some(t=>t.name===params?.name)||typeof task!=='string'||!task.trim()||task.length>2000||
      Object.keys(params.arguments).length!==1){error(-32602,'Invalid tool or arguments');continue}
    try{
      const limit=budget(root);
      const hint=(await assist(root,task,params.name==='repostride_plan')).ctx;
      const text=hint&&Math.ceil(Buffer.byteLength(hint)/4)<=limit?hint:'';
      send({result:{content:text?[{type:'text',text}]:[]}});
    }catch{send({result:{isError:true,content:[{type:'text',text:'Local memory unavailable'}]}})}
  }
}
