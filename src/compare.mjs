import fs from 'node:fs';
import {createInterface} from 'node:readline';

export async function totals(file){
  if(!fs.lstatSync(file).isFile())throw Error('Choose a regular Codex JSONL file');
  const input=fs.createReadStream(file,{encoding:'utf8'});
  const lines=createInterface({input,crlfDelay:Infinity});
  let turns=0,pending=0,inputTokens=0,cached=0,output=0,commands=0,searches=0;
  try{
    for await(const line of lines){
      if(!line.trim())continue;
      const item=JSON.parse(line.replace(/^\uFEFF/,''));
      if(item?.type==='turn.started')pending++;
      if(item?.type==='item.completed'&&item.item?.type==='command_execution'){
        commands++;
        const cmd=String(item.item.command||'').replace(/^.*?\s-Command\s+['"]?/i,'')
          .replace(/^(?:\/\S+\/)?(?:ba)?sh -lc ['"]?/,'');
        if(/(?:^|[;|&])\s*(?:rg|grep|git grep|find|fd|ls|dir|Get-ChildItem|Select-String)(?:\s|$)/i.test(cmd))searches++;
      }
      if(item?.type==='turn.failed'||item?.type==='error')throw Error('A run reported an error. Review it separately.');
      if(item?.type!=='turn.completed')continue;
      const usage=item.usage;
      if(!usage||![usage.input_tokens,usage.cached_input_tokens,usage.output_tokens].every(n=>Number.isSafeInteger(n)&&n>=0)
        ||usage.cached_input_tokens>usage.input_tokens)throw Error('Incomplete or inconsistent token counts');
      turns++;
      pending=Math.max(0,pending-1);
      inputTokens+=usage.input_tokens;
      cached+=usage.cached_input_tokens;
      output+=usage.output_tokens;
    }
  }finally{input.destroy()}
  if(!turns||pending)throw Error('Expected complete Codex usage records');
  return {turns,commands,searches,input:inputTokens,cached,output,total:inputTokens+output,uncachedPlusOutput:inputTokens-cached+output};
}

export async function compare(...files){
  const pairs=[];
  for(let i=0;i<files.length;i+=2){
    const baseline=await totals(files[i]),repostride=await totals(files[i+1]);
    const reduction=key=>baseline[key]?Number((100*(1-repostride[key]/baseline[key])).toFixed(2)):null;
    pairs.push({baseline,repostride,totalReductionPct:reduction('total'),uncachedPlusOutputReductionPct:reduction('uncachedPlusOutput')});
  }
  const sum=(side,key)=>pairs.reduce((n,v)=>n+v[side][key],0);
  const reduction=key=>sum('baseline',key)?Number((100*(1-sum('repostride',key)/sum('baseline',key))).toFixed(2)):null;
  return {tasks:pairs.length,lowerTotal:pairs.filter(p=>p.baseline.total>p.repostride.total).length,
    fewerCommands:sum('baseline','commands')-sum('repostride','commands'),
    fewerSearches:sum('baseline','searches')-sum('repostride','searches'),
    totalReductionPct:reduction('total'),uncachedPlusOutputReductionPct:reduction('uncachedPlusOutput'),
    scope:'Recorded usage and shell commands. Search counts are heuristic. Verify equivalent tasks and passing checks separately. Negative means more usage.',pairs};
}
