// Offline analysis. Log files, pass flags and wall times come from the study.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {totals} from '../src/compare.mjs';
const arms=['plain','v71','v72'];
const fields=['uncached','cached','output','total','seconds'];
const percent=(a,b)=>a?Number((100*(1-b/a)).toFixed(2)):null;
export async function three(file){
  const {model,effort,rates,runs}=JSON.parse(fs.readFileSync(file,'utf8'));
  if(!model||!effort||!Array.isArray(runs)||!runs.length)throw Error('Provide model, effort and runs.');
  const prices=fields.slice(0,3);
  if(rates&&!prices.every(k=>Number.isFinite(rates[k])&&rates[k]>=0))throw Error('Invalid rates');
  const metrics=rates?[...fields,'estimatedUSD']:fields;
  const tasks=new Set(),seen=new Set(),rows=[];
  for(const {repo,task,repeat,...records} of runs){
    const key=JSON.stringify([repo,task,repeat]);
    if(!repo||!task||!Number.isSafeInteger(repeat)||repeat<1||tasks.has(key))throw Error('Missing or duplicate task repeat');
    tasks.add(key);
    const row={repo,task,repeat};
    for(const arm of arms){
      const {log,pass,seconds}=records[arm]||{};
      if(!log||typeof pass!=='boolean'||!Number.isFinite(seconds)||seconds<=0)throw Error('Missing log, pass or time for '+arm);
      const name=fs.realpathSync(path.resolve(path.dirname(file),log));
      const stat=fs.statSync(name,{bigint:true});
      const id=stat.dev+'-'+stat.ino;
      if(seen.has(id))throw Error('Reused log');
      seen.add(id);
      const {input,cached,output,total}=await totals(name);
      const own=row[arm]={pass,seconds,uncached:input-cached,cached,output,total};
      if(rates)own.estimatedUSD=prices.reduce((s,k)=>s+own[k]*rates[k],0)/1e6;
    }
    rows.push(row);
  }
  function report(group){
    const sum=(arm,key)=>group.reduce((s,r)=>s+r[arm][key],0);
    const summary={runs:group.length};
    for(const arm of arms){
      const result=summary[arm]={passed:group.filter(r=>r[arm].pass).length};
      for(const k of metrics){
        const total=sum(arm,k);
        const changes=group.map(r=>percent(r.plain[k],r[arm][k])).filter(n=>n!==null).sort((a,b)=>a-b);
        result[k]={total,vsPlainPct:percent(sum('plain',k),total),minPct:changes[0]??null,maxPct:changes.at(-1)??null,
          increased:group.filter(r=>r[arm][k]>r.plain[k]).length};
      }
    }
    return summary;
  }
  return {model,effort,rates,all:report(rows),allPassed:report(rows.filter(r=>arms.every(a=>r[a].pass))),rows};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))
  console.log(JSON.stringify(await three(process.argv[2]),null,2));
