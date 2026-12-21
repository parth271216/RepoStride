import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {init,available} from './engine.mjs';
import {digest} from './events.mjs';
import {safeFile} from './project.mjs';
import {library} from './library.mjs';
import {valid} from './procedures.mjs';

const testFile=f=>/(^|\/)(?:tests?|testing|__tests__)\/|(?:\.|-)(?:test|spec)\.|(?:^|\/)test_|_test\.py$/i.test(f);
export function pair(root,source,test){
  const a=safeFile(root,source),b=safeFile(root,test);
  if(!a||!b||testFile(source)||!testFile(test))return;
  return {source,test,from:digest(fs.readFileSync(a.file)),to:digest(fs.readFileSync(b.file))};
}
export function testPath(command){
  if(!valid(command))return;
  return command.split(' ').map(part=>part.split('::')[0]).find(f=>/\.(?:py|[mc]?js)$/.test(f)&&testFile(f));
}
export function saveLinks(root,kind,links,save){
  if(!['history','team'].includes(kind))throw Error('Invalid import');
  const candidates=links.map(row=>({...row,evidence:[kind+' (review only)'+
    (row.logs>1?' · '+row.logs+' logs':'')],history:0}));
  if(save&&candidates.length){
    const dest=path.join(init(root),kind+'.json'),tmp=dest+'.'+randomUUID();
    fs.writeFileSync(tmp,JSON.stringify({time:Date.now(),candidates}),{flag:'wx',mode:0o600});
    fs.renameSync(tmp,dest);
  }
  return {saved:save&&!!links.length,verified:false,links:links.map(({source,test})=>({source,test}))};
}
// Share only test paths and fingerprints. Never import a command, confidence or session.
export function exportTeam(root){
  const rows=new Map();
  for(const s of library(root,available)){
    if(s.state!=='ready')continue;
    const test=testPath(s.command);
    for(const source of s.writes){
      const row=pair(root,source,test);
      if(row)rows.set(source+'|'+test,row);
    }
  }
  if(rows.size>1000)throw Error('More than 1000 paths. Narrow this project before sharing.');
  return {format:'repostride-links-v1',links:[...rows.keys()].sort().map(k=>rows.get(k))};
}
export function importTeam(root,file,save=false){
  const st=fs.lstatSync(file);
  if(!st.isFile()||st.nlink!==1||st.size>1048576)throw Error('Expected a regular team file up to 1 MiB.');
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  if(data?.format!=='repostride-links-v1'||!Array.isArray(data.links)||data.links.length>1000||
    Object.keys(data).length!==2)throw Error('Invalid team format');
  const seen=new Set();
  const links=data.links.map(item=>{
    const row=pair(root,item?.source,item?.test);
    if(!row||Object.keys(item).length!==4||item.from!==row.from||item.to!==row.to||
      seen.has(row.source+'|'+row.test))throw Error('Invalid, duplicate or outdated team link. Check the project revision.');
    seen.add(row.source+'|'+row.test);
    return row;
  });
  return saveLinks(root,'team',links,save);
}
