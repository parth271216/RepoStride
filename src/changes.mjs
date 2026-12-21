// Read the current file on every request. Keep only hashes from the last FULL copy.
// A delta is always relative to that full copy, never to another delta.
import fs from 'node:fs';
import path from 'node:path';
import {digest} from './events.mjs';
import {init,maxSize} from './engine.mjs';

const lines=s=>s.match(/[^\n]*\n|[^\n]+$/g)||[];
const maxLines=3000,ttl=300000;
const hashLine=(key,line)=>digest(key+'\n'+line);
function load(file,now){
  try{
    const st=fs.lstatSync(file);
    if(!st.isFile()||st.size>250000)return;
    const d=JSON.parse(fs.readFileSync(file,'utf8'));
    const valid=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
    if(d.v===1&&Number.isSafeInteger(d.when)&&now>=d.when&&now-d.when<ttl&&valid(d.hash)&&
      Array.isArray(d.lines)&&d.lines.length<=maxLines&&d.lines.every(valid))return d;
  }catch{}
}
// Return disjoint edits in original line coordinates. Keep one matching context line
// on either side, merging neighbors to avoid emitting the same line twice.
export function edits(a,b){
  const n=a.length,m=b.length;
  if((n+1)*(m+1)>1200000)return null;
  const width=m+1,table=new Uint16Array((n+1)*width);
  for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--){
    const p=i*width+j;
    table[p]=a[i]===b[j]?1+table[p+width+1]:Math.max(table[p+width],table[p+1]);
  }
  let i=0,j=0;
  const changes=[];
  while(i<n||j<m){
    if(i<n&&j<m&&a[i]===b[j]){i++;j++;continue}
    const start=i,next=j;
    while(i<n||j<m){
      if(i<n&&j<m&&a[i]===b[j])break;
      const p=i*width+j;
      if(i<n&&(j===m||table[p+width]>=table[p+1]))i++;else j++;
    }
    const last=changes.at(-1);
    if(last&&start-last.end<=2){last.end=i;last.until=j}
    else changes.push({start,end:i,next,until:j});
  }
  return changes.map(({start,end,next,until})=>{
    const left=Math.min(1,start,next),right=Math.min(1,n-end,m-until);
    return {start:start-left,end:end+right,next:next-left,until:until+right};
  });
}

export function changes(cwd,file,session,force=false,now=Date.now(),expected,focus){
  if(!session||session.startsWith('-')||!file)throw Error('Use changes --session ID FILE');
  if(focus!==undefined&&!/^[A-Za-z_][A-Za-z_0-9]{0,127}$/.test(focus))throw Error('Choose a single identifier for --focus');
  const location=path.resolve(cwd,file),stat=fs.lstatSync(location);
  if(!stat.isFile()||stat.size>maxSize)throw Error('Expected a regular file up to 32 MiB.');
  const buf=fs.readFileSync(location),text=buf.toString('utf8');
  if(expected!==undefined&&expected!==text)return '';
  if(text.includes('\0')||!Buffer.from(text).equals(buf))throw Error('Use changes only for UTF-8 text.');
  const root=init(cwd),key=digest(JSON.stringify([session,location]));
  const stored=path.join(root,key+'.baseline');
  const src=buf.length<=256*1024?lines(text):null;
  if(!src||src.length>maxLines){
    // Prevent a later request from referring back past this untracked full read.
    const tmp=stored+'.'+process.pid;
    fs.writeFileSync(tmp,'{}',{flag:'wx',mode:0o600});
    fs.renameSync(tmp,stored);
    return '[Full file, outside tracking limit]\n'+text;
  }
  const hash=digest(buf),version=hash.slice(0,12);
  const fingerprints=src.map(s=>hashLine(key,s));
  const baseline=force?null:load(stored,now);
  if(baseline){
    const before=baseline.hash.slice(0,12);
    if(baseline.hash===hash&&!focus)return '[Matches full '+before+'. Add --full before --session to refresh.]\n';
    const blocks=edits(baseline.lines,fingerprints);
    if(blocks?.length){
      let delta='[Changes from full '+before+' to '+version+'. Replace original ranges. Add --full before --session to refresh.]\n';
      for(const {start,end,next,until} of blocks){
        delta+='@@ -'+(start+1)+','+(end-start)+' +'+(next+1)+','+(until-next)+' @@\n';
        delta+=src.slice(next,until).join('');
      }
      // With a named target, show a delta only if the one occurrence in
      // the current file is visible in the actual excerpt, never in metadata.
      if(focus){
        const word=new RegExp('(?<![\\p{L}\\p{N}_$])'+focus+'(?![\\p{L}\\p{N}_$])','gu');
        const unique=text.match(word)?.length===1;
        if(unique&&blocks.some(({next,until})=>src.slice(next,until).join('').match(word))&&
           Buffer.byteLength(delta)<buf.length)return delta;
      }else if(Buffer.byteLength(delta)<buf.length)return delta;
    }
  }
  const tmp=stored+'.'+process.pid;
  fs.writeFileSync(tmp,JSON.stringify({v:1,when:now,hash,lines:fingerprints}),{flag:'wx',mode:0o600});
  fs.renameSync(tmp,stored);
  return '[Full '+version+' | '+src.length+' lines]\n'+text;
}
