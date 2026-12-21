// Analyze paired Codex JSONL files locally. Never execute commands from a log.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {compare} from '../src/compare.mjs';

export async function report(manifest){
  const {model,effort,rates,pairs}=JSON.parse(fs.readFileSync(manifest,'utf8'));
  if(!model||!effort||!Array.isArray(pairs)||!pairs.length)throw Error('Supply a model, effort and matched pairs.');
  const keys=['uncached','cached','output'];
  if(rates&&!keys.every(k=>Number.isFinite(rates[k])&&rates[k]>=0))throw Error('Expected USD rates per million tokens.');
  const seen=new Set(),tasks=new Map(),runs=new Set(),repos=new Set(),rows=[];
  const summarize=usage=>{
    const {input,cached,output,total}=usage;
    const row={uncached:input-cached,cached,output,total};
    if(rates)row.estimatedUSD=keys.reduce((s,k)=>s+row[k]*rates[k],0)/1e6;
    return row;
  };
  for(const {repo,task,repeat,base,withRepoStride,passBase,passRepoStride} of pairs){
    if(!repo||!task||!Number.isSafeInteger(repeat)||repeat<1||typeof passBase!=='boolean'||typeof passRepoStride!=='boolean')
      throw Error('Each pair needs a repository, task, repeat number and both check outcomes.');
    const id=JSON.stringify([repo,task]),run=JSON.stringify([repo,task,repeat]);
    if(runs.has(run))throw Error('Duplicate task and repeat');
    runs.add(run);repos.add(repo);tasks.set(id,(tasks.get(id)||0)+1);
    const files=[base,withRepoStride].map(name=>{
      const file=fs.realpathSync(path.resolve(path.dirname(manifest),name));
      if(seen.has(file))throw Error('Reused log file');
      seen.add(file);
      return file;
    });
    const [measured]=(await compare(...files)).pairs;
    rows.push({repo,task,repeat,passBase,passRepoStride,base:summarize(measured.baseline),withRepoStride:summarize(measured.repostride)});
  }
  const fields=[...keys,'total',...(rates?['estimatedUSD']:[])];
  function aggregate(group){
    const summary={pairs:group.length};
    for(const k of fields){
      const sum=side=>group.reduce((s,r)=>s+r[side][k],0);
      const base=sum('base'),withRepoStride=sum('withRepoStride');
      const pct=(a,b)=>a?Number((100*(1-b/a)).toFixed(2)):null;
      const changes=group.map(r=>pct(r.base[k],r.withRepoStride[k])).filter(v=>v!==null).sort((a,b)=>a-b);
      summary[k]={base,withRepoStride,reductionPct:pct(base,withRepoStride),minPct:changes[0]??null,maxPct:changes.at(-1)??null,
        increased:group.filter(r=>r.withRepoStride[k]>r.base[k]).length};
    }
    return summary;
  }
  return {model,effort,rates,repositories:repos.size,tasks:tasks.size,minRepeats:Math.min(...tasks.values()),
    basePassed:rows.filter(r=>r.passBase).length,repostridePassed:rows.filter(r=>r.passRepoStride).length,
    all:aggregate(rows),bothPassed:aggregate(rows.filter(r=>r.passBase&&r.passRepoStride)),rows};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))
  console.log(JSON.stringify(await report(process.argv[2]),null,2));
