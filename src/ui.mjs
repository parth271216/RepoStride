import http from 'node:http';
import fs from 'node:fs';
import {randomBytes} from 'node:crypto';
import {available} from './engine.mjs';
import {edit,library,graph,stats} from './library.mjs';
import {previewProject} from './project.mjs';
import {efficiency} from './continuity.mjs';
import {skills,procedure} from './skills.mjs';
import {patterns} from './planner.mjs';
import {decisions} from './decisions.mjs';
import {assist} from './planner.mjs';
import {savedHistory} from './history.mjs';

function example(){
  return [
    ['Session token','auth/session',[],6],
    ['Sign in','auth/login',['auth/session'],4],
    ['Cart totals','store/cart',[],8],
    ['Checkout','store/checkout',['auth/login','store/cart'],5],
    ['Email receipt','mail/receipt',['store/checkout'],3],
    ['Order history','store/orders',['store/checkout'],1]
  ].map(([label,name,refs,support],i)=>({
    id:String(i+1).padStart(16,'0'),label,writes:['src/'+name+'.js'],
    reads:refs.map(x=>'src/'+x+'.js'),dependencies:[],state:support>1?'ready':'learning',
    support,command:'node --test tests/'+name+'.test.js'
  }));
}
export async function serveMap(root,demo=false){
  const secret=randomBytes(24).toString('hex'),base='/'+secret+'/';
  const page=fs.readFileSync(new URL('./map.html',import.meta.url));
  let samples=demo?example():null,origin;
  const server=http.createServer(async(req,res)=>{
    const send=(status,data,type='application/json')=>{
      res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
      res.end(data);
    };
    if('http://'+req.headers.host!==origin||!req.url.startsWith(base)||
       req.headers.origin&&req.headers.origin!==origin)return send(403);
    try{
      const route=req.url.slice(base.length);
      if(!route&&req.method==='GET')return send(200,page,'text/html');
      if(route==='map'&&req.method==='GET'){
        const rows=samples??library(root,available);
        const learned=demo?{links:[{from:'0000000000000002',to:'0000000000000003',support:3,kind:'observed'}]
          .filter(e=>samples.some(s=>s.id===e.from)&&samples.some(s=>s.id===e.to)),prefixes:[]}:skills(root);
        const items=rows.map(row=>{
          const {id,label,state,support,writes,reads,command,dependencies}=row;
          const info=demo?{confidence:support>1?Math.min(98,72+support*4):0,history:support>1?['passed','passed']:[]}:procedure(row);
          return {id,label,state,support,writes,reads,command,dependencies,info};
        });
        const templates=demo?[]:patterns(rows);
        let topics=[];
        if(demo)topics=['auth','payments'];
        else try{topics=decisions(root).approved.filter(r=>!r.stale).map(r=>r.topic)}catch{}
        const records=demo?[]:stats(root);
        const usage=records.flatMap(r=>r.usage?[r.usage]:[]);
        const uncached=usage.reduce((n,r)=>n+r.input-r.cached,0);
        const project=demo?undefined:previewProject(root);
        const routines=demo?[]:savedHistory(root);
        return send(200,JSON.stringify({demo,items,project,routines,templates,topics,alternatives:learned.alternatives||[],edges:graph(items),sequences:learned.links,prefixes:learned.prefixes,uncached:usage.length?uncached:null,
          efficiency:demo?{sessions:8,hints:12,loops:2,turns:6,total:75122,uncached:4900,cached:69700,output:522,checks:7,netBytes:12510}:efficiency(records)}));
      }
      if(route==='preview'&&!demo&&req.method==='POST'){
        if(req.headers.origin!==origin||req.headers['x-repostride']!==secret)return send(403);
        let task='';
        req.setEncoding('utf8');
        for await(const chunk of req){
          task+=chunk;
          if(task.length>4096)return send(413);
        }
        if(!task.trim())return send(400);
        const {ctx,reason,estimatedHint,match}=await assist(root,task);
        return send(200,JSON.stringify({ctx,reason,estimatedHint,match}));
      }
      const update=/^item\/([a-f0-9]{16})\/(mute|enable)$/.exec(route);
      if(update&&!demo&&req.method==='POST'){
        if(req.headers.origin!==origin||req.headers['x-repostride']!==secret)return send(403);
        edit(root,update[1],update[2]);return send(200,'{}');
      }
      if(/^item\/[a-f0-9]{16}$/.test(route)&&req.method==='DELETE'){
        if(req.headers.origin!==origin||req.headers['x-repostride']!==secret)return send(403);
        const id=route.slice(5);
        if(demo)samples=samples.filter(s=>s.id!==id);
        else edit(root,id,'delete');
        return send(200,'{}');
      }
      send(404);
    }catch{send(409,'{"error":"Memory unavailable or changed"}')}
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  origin='http://127.0.0.1:'+server.address().port;
  return {server,url:origin+base};
}
