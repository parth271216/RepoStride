import fs from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';

const url='https://huggingface.co/CompendiumLabs/bge-small-en-v1.5-gguf/resolve/d32f8c040ea3b516330eeb75b72bcc2d3a780ab7/bge-small-en-v1.5-q8_0.gguf';
const size=36806944;
const run=promisify(execFile);
const curl=process.platform==='win32'&&process.env.SystemRoot&&path.join(process.env.SystemRoot,'System32','curl.exe');
async function fetchPart(start,end,attempt){
  const source=url+'?download=true';
  const range=start+'-'+end;
  if(curl&&path.isAbsolute(curl)&&fs.existsSync(curl)&&attempt<4){
    const {stdout}=await run(curl,['--disable','--proto','=https','-fsSL','--max-time','95','--range',range,source],
      {windowsHide:true,encoding:'buffer',maxBuffer:524288+1024});
    return stdout;
  }
  const r=await fetch(source,{headers:{Range:'bytes='+range},signal:AbortSignal.timeout(120000)});
  if(r.status!==206||r.headers.get('content-range')!=='bytes '+range+'/'+size){
    await r.body?.cancel();
    throw Error('Unexpected response fetching BGE ('+r.status+')');
  }
  return Buffer.from(await r.arrayBuffer());
}
export function verified(file){
  return fs.existsSync(file)&&fs.lstatSync(file).isFile()&&fs.statSync(file).size===size&&
    createHash('sha256').update(fs.readFileSync(file)).digest('hex')==='ec38e8da142596baa913124ae50550de284b6916bf59577ef2f0cb9660c2f514';
}
export async function download(file){
  if(verified(file))return;
  if(fs.existsSync(file))throw Error('Unexpected model file. Move it aside before reinstalling.');
  const tmp=file+'.'+randomUUID();
  const buffer=Buffer.alloc(size);
  const partSize=524288;
  let offset=0,loaded=0,stopped=false;
  async function worker(){
    while(!stopped&&offset<size){
      const start=offset,end=Math.min(size,offset+partSize)-1;
      offset=end+1;
      for(let attempt=1;!stopped;attempt++){
        try{
          const chunk=await fetchPart(start,end,attempt);
          if(chunk.length!==end-start+1)throw Error('Incomplete download');
          chunk.copy(buffer,start);
          loaded+=chunk.length;
          if(loaded%2097152===0||loaded===size)console.error('RepoStride · BGE download '+Math.round(100*loaded/size)+'%');
          break;
        }catch(err){
          if(attempt>=4){stopped=true;throw err}
          await new Promise(resolve=>setTimeout(resolve,attempt*1000));
        }
      }
    }
  }
  await Promise.all(Array.from({length:5},worker));
  fs.writeFileSync(tmp,buffer,{mode:0o600,flag:'wx'});
  try{
    if(!verified(tmp))throw Error('BGE checksum failed');
    fs.copyFileSync(tmp,file,fs.constants.COPYFILE_EXCL);
  }finally{fs.unlinkSync(tmp)}
}
