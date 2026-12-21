import {createInterface} from 'node:readline';
import {once} from 'node:events';
export async function meter(pass=false){
  let input=0,cached=0,output=0,turns=0,invalid=0;
  for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
    if(pass&&!process.stdout.write(line+'\n'))await once(process.stdout,'drain');
    if(!line.trim())continue;
    let item;
    try{item=JSON.parse(line)}catch{invalid++;continue}
    if(item?.type!=='turn.completed')continue;
    const u=item.usage;
    if(!u||![u.input_tokens,u.output_tokens,u.cached_input_tokens??0].every(n=>Number.isSafeInteger(n)&&n>=0)
        ||u.cached_input_tokens>u.input_tokens){invalid++;continue}
    input+=u.input_tokens;cached+=u.cached_input_tokens??0;output+=u.output_tokens;
    const stats={turn:++turns,input,cached,uncached:input-cached,output,total:input+output};
    if(pass)console.error('RepoStride · '+stats.total+' tokens · '+cached+' cached · '+output+' output');
    else console.log(JSON.stringify(stats));
  }
  if(invalid)console.error('RepoStride · Skipped '+invalid+' invalid records.');
  if(!turns){console.error('RepoStride · No completed Codex usage records.');process.exitCode=2}
}
