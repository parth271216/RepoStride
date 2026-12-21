import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {gitChanges,discover,indexProject,safeFile,related} from './project.mjs';
import {importsFor} from './imports.mjs';
import {assist} from './planner.mjs';
import {digest} from './events.mjs';

const isTest=f=>/(^|\/)(?:tests?|testing|__tests__)\/|[.-](test|spec)\.|(^|\/)test_|_test\.py$/i.test(f);
const negatives=['Fix aquaponics','Repair neutron spectra','Fix lunar landing','Update kumquat harvest','Fix violins','Debug wind turbines'];
export async function benchmark(target){
  const root=fs.realpathSync.native(target);
  if(!fs.existsSync(path.join(root,'.git')))throw Error('Choose a Git checkout root');
  const tmp=fs.realpathSync.native(os.tmpdir());
  if(tmp===root||tmp.startsWith(root+path.sep))throw Error('Choose a temporary directory outside the target');
  const work=fs.mkdtempSync(path.join(tmp,'repostride-bench-'));
  try{
    const commits=gitChanges(root,60);
    const {hashes,partial}=discover(root);
    const files=new Set(Object.keys(hashes)),edges=new Map(),gold=new Map(),counts=new Map();
    const link=(a,b,kind)=>{
      if(!files.has(a)||!files.has(b)||a===b)return;
      edges.set(a+'|'+b,{a,b,kind});
      if(!isTest(a)&&isTest(b)){
        if(!gold.has(a))gold.set(a,new Set());
        gold.get(a).add(b);
      }
    };
    for(const f of files){
      const entry=safeFile(root,f);
      if(!entry)throw Error('Source changed during scan');
      const bytes=fs.readFileSync(entry.file);
      if(digest(bytes)!==hashes[f])throw Error('Source changed during scan');
      const out=path.join(work,f);
      fs.mkdirSync(path.dirname(out),{recursive:true});
      fs.writeFileSync(out,bytes,{flag:'wx'});
      for(const dep of importsFor(f,bytes.toString('utf8'),files))link(dep,f,'import');
    }
    let usable=0,noise=0;
    for(const c of commits){
      if(c.skip){noise++;continue}
      const src=c.names.filter(f=>files.has(f)&&!isTest(f)),tests=c.names.filter(f=>files.has(f)&&isTest(f));
      if(!src.length||src.length>3||!tests.length||tests.length>5||c.names.length>15)continue;
      usable++;
      for(const a of src)for(const b of tests){
        link(a,b,'co-edit');
        const id=a+'|'+b;
        counts.set(id,(counts.get(id)||0)+1);
      }
    }
    const neighbors=new Map();
    for(const {a,b} of edges.values())for(const [from,to] of [[a,b],[b,a]]){
      if(!neighbors.has(from))neighbors.set(from,new Set());
      neighbors.get(from).add(to);
    }
    const prior=Array.from(counts,([pair,history])=>{
      const [source,test]=pair.split('|');return {source,test,history};
    });
    indexProject(work,false,prior);
    const times=[],rows=[];
    async function probe(mode,prompt,source){
      const start=performance.now();
      const r=await assist(work,prompt);
      times.push(performance.now()-start);
      const ok=mode==='silence'?!r.ctx:r.source===source&&gold.get(source).has(r.test);
      rows.push({mode,prompt,ok,suggested:r.test??null,tokens:Math.ceil(Buffer.byteLength(r.ctx||'')/4)});
    }
    let lookup=0;
    for(const source of [...gold.keys()].sort()){
      if(related(work,source).some(r=>gold.get(source).has(r.test)))lookup++;
      await probe('exact','Fix '+source,source);
      await probe('short','Fix '+path.parse(source).name,source);
    }
    for(const q of negatives)await probe('silence',q);
    const score=mode=>{
      const g=rows.filter(r=>r.mode===mode);
      return {correct:g.filter(r=>r.ok).length,total:g.length};
    };
    times.sort((a,b)=>a-b);
    return {scanned:commits.length,skipped:commits.length-usable,noise,usable,partial,
      graph:{nodes:files.size,edges:edges.size,hubs:[...neighbors.values()].filter(n=>n.size>=2).length},
      indexed:{correct:lookup,total:gold.size},exact:score('exact'),short:score('short'),silence:score('silence'),
      cap:{within:rows.filter(r=>r.tokens<=65).length,total:rows.length,max:Math.max(...rows.map(r=>r.tokens))},
      medianMs:+times[Math.floor(times.length/2)].toFixed(2),p95Ms:+times[Math.ceil(times.length*.95)-1].toFixed(2),rows};
  }finally{fs.rmSync(work,{recursive:true,force:true})}
}
