#!/usr/bin/env node
import {version} from '../src/version.mjs';
import fs from 'node:fs';
import {handoff,efficiency} from '../src/continuity.mjs';
import path from 'node:path';
import {downstream,recordOutcome,budget,semanticMode} from '../src/library.mjs';
import {assist,smartPlan,template,adapt} from '../src/planner.mjs';
import {skills} from '../src/skills.mjs';
import {decisions,proposals} from '../src/decisions.mjs';
import {patterns,previewPattern} from '../src/planner.mjs';
import {detect} from '../src/setup.mjs';
import {search,semantic,embed,closeModel} from '../src/semantic.mjs';
import {library,graph,paths,chain,edit,stats,metric,prune,config,health} from '../src/library.mjs';
import {dashboard} from '../src/dashboard.mjs';
import {indexProject,related,importSession} from '../src/project.mjs';
import {meter} from '../src/meter.mjs';
import {changes} from '../src/changes.mjs';
import {configure,verify} from '../src/setup.mjs';
import {guide,plans,sequenceGraph,workflows,preflight} from '../src/procedures.mjs';
import {available} from '../src/engine.mjs';
import {readOnce} from '../src/engine.mjs';
import {spawnSync} from 'node:child_process';
import {compact,compactCommand} from '../src/compact.mjs';
import {parseLog} from '../src/events.mjs';
import {tools} from '../src/events.mjs';
import {init,load,analyze,remember,recall,hook,hookWorkspace,maxSize,sessionOutput} from '../src/engine.mjs';
import {terminal,html} from '../src/report.mjs';

const args=process.argv.slice(2), cmd=args.shift()||'help';
const cwd=process.cwd();
const summary=r=>r.error?r:{saved:r.saved,links:r.links.length,routines:r.routines.length,
  repeated:r.routines.filter(w=>w.support>=2).length,...r.stats};
const quick = `RepoStride 10.2 | Local memory for coding agents

  npx repostride tour           Try an offline example in a temporary project
  npx repostride start          Scan this project and local history, then show the dashboard URL
  repostride ui --demo              Explore a sample project offline
  repostride init                   Map files, Git and local agent history
  repostride init --no-history      Skip the chat scan
  repostride history --show         Review past workflows offline
  repostride bench --repo PATH      Benchmark a local Git checkout offline
  repostride export / import        Share workflows for review via Git
  repostride decide "Fix FILE"      Preview a hint, without calling an agent
  repostride codex --write "task"   Run Codex with memory and workspace edits
  repostride ui --history           Explore memory and refresh past workflows

Optional: setup --ai downloads local search. See repostride help all for more.`;
const help = `RepoStride ${version} · Intelligent · Local memory for coding agents

  repostride setup [--no-git] [--history] [--ai]  Map this repo, optionally scan chats or add AI
  repostride init [--no-history] [--no-git]  Map this project and recent local agent logs
  repostride history [--save]                Preview or save links and past workflows
  repostride history --show|--clear          Inspect or forget the history index
  repostride history --watch                 Refresh changed logs every minute until Ctrl+C
  repostride share export FILE               Write reviewable routes to a new file
  repostride export                          Write .repostride/workflows.jsonl
  repostride import                          Review locally rechecked shared workflows
  repostride bench --repo PATH               Measure local retrieval in a temporary copy
  repostride share import FILE [--save]      Preview or store unverified team links
  repostride ui [--demo|--history]           Local map, optional live history refresh
  repostride scan [--git]                    Refresh the test map
  repostride related FILE                    Inspect unverified test candidates
  repostride import FILE.jsonl [--save]      Preview or store local Codex test links

  repostride tour                            See a workflow learned and recalled offline
  repostride plan "task then task"           Preview dependency-ordered steps
  repostride solve [--write] "task"          Codex with a bounded plan
  repostride template ID MODULE NEW.json     Export reusable steps for review
  repostride adapt FILE MODULE               Preview unverified steps in this project
  repostride solve [--write] --template FILE MODULE "task"
  repostride mcp [PROJECT]                   Serve recall and planning over stdio
  repostride semantic status                Check the local model and project setup
  repostride semantic index                 Embed filenames and docs of ready workflows
  repostride reject ID "task"               Suppress a mistaken match for that topic
  repostride inspect ID                     Inspect a workflow and its dependencies
  repostride semantic off                   Disable local embeddings in this project
  repostride semantic search "task"          Search taught examples locally
  repostride memory ID teach "short phrase"  Teach another way to ask
  repostride memory ID unlearn|helpful|miss  Clear examples or give feedback
  repostride budget [0-65]                   Limit estimated reminder tokens
  repostride demo [--html sample.html]       Try generated logs
  repostride doctor FILE|DIR|-               Analyze JSON or JSONL without saving
  repostride decisions                       Inspect project conventions and proposed decisions
  repostride decisions approve TOPIC         Approve a current suggestion
  repostride decisions set TOPIC "note"      Save a short trusted project decision
  repostride decisions delete TOPIC          Remove a decision
  repostride patterns [ID MODULE]            Inspect recurring workflows or preview an adaptation
  repostride init --agent auto               Connect detected agents in this project
  repostride status                          Inspect project hook configuration
  repostride codex [--write] "task"          Run Codex with automatic local memory
  repostride codex --compact [--write] "task"  Suggest session folding for known checks (needs repostride on PATH)
  repostride codex --observe [--write] "task"  Record without sending suggestions
  repostride verify                          Check for recent prompt and tool events
  repostride activity                        Show last received hook events by client
  repostride memory [ID]                     Inspect stored file procedures
  repostride memory ID label WORDS           Rename a file procedure for search
  repostride memory ID mute|enable|delete    Manage a file procedure
  repostride links                           Inspect file dependencies
  repostride skills                          Discover shared steps and repeated check sequences
  repostride paths [read:FILE edit:FILE ...] Inspect verified branches or next steps
  repostride chain ID                        Compose a plan for review only
  repostride find TASK                       Inspect combined search rankings
  repostride decide TASK                     Explain the file hint budget
  repostride optimize on|off                 Opt into Claude Bash output reduction
  repostride cleanup [on|off|apply]          Preview, schedule or prune expired data
  repostride usage                           Inspect local output and hint counts
  repostride stats                           View recorded efficiency metrics
  repostride handoff save [next step]        Save recent edits and last supported check
  repostride handoff [show|clear]            Preview or clear the local handoff
  repostride dashboard FILE.html             Save an offline project dashboard
  repostride disconnect [--agent NAME]       Remove the RepoStride integration
  repostride meter [--pass]                  Track Codex turn usage from stdin
  repostride compare BASE.jsonl WITH.jsonl   Compare one or more pairs of Codex runs
  repostride graph                           Inspect repeated workflows
  repostride routes                          Show verified command pairs
  repostride workflows [ID]                  Inspect successful paths of 2–5 steps
  repostride propose SCOPE                   Review a scoped workflow or inferred draft
  repostride plans                           Inspect recent targeted test procedures
  repostride suggest TASK                    Return one matching test hint or stay quiet
  repostride read [--session ID] FILE        Skip unchanged text within five minutes
  repostride changes [--full | --focus NAME] --session ID FILE
                                         Compare with the last full read in this session
  repostride learn FILE|DIR|-                Remember normalized events in .repostride/
  repostride report                          Inspect local memory
  repostride hint                            Print only currently relevant hints
  repostride hook                            Receive an opt-in hook event on stdin
  repostride compact [--save FILE]           Fold passing tests and repeated lines
  repostride run [--session ID [--dense]] [--save FILE] -- EXE ARGS
                                         Fold stdout, optionally reuse exact repeats
  repostride --version                       Show the version

Reports support --json or --html NEW_FILE. No files are overwritten.
Only use compact or run for human-readable text. See README for examples.`;
const writeNew=(target,data)=>fs.writeFileSync(target,data,{flag:'wx',mode:0o600});
function report(logs,label){
  const r=analyze(logs);
  if(!args.length)return console.log(terminal(r,label));
  if(args.length===1&&args[0]==='--json')return console.log(JSON.stringify(r,null,2));
  if(args.length===2&&args[0]==='--html'&&/\.html?$/i.test(args[1])){
    writeNew(args[1],html(r,label));
    return console.log('Local HTML report created.');
  }
  throw Error('Choose --json or --html NEW_FILE.html.');
}
function filter(run){
  let save,session,dense=false;
  if(run&&args[0]==='--session'){
    args.shift();session=args.shift();
    if(!session||session.startsWith('-'))throw Error('Supply a fresh session ID for each conversation.');
    if(args[0]==='--dense'){args.shift();dense=true}
    init(cwd);
  }
  if(args[0]==='--save'){
    args.shift();save=args.shift();
    if(!save||save==='--')throw Error('Specify a new file for the original stdout.');
    if(fs.existsSync(save))throw Error('Save destination exists. Choose a new file.');
  }
  let buf;
  if(run){
    if(args.shift()!=='--'||!args[0])throw Error('Use repostride run -- EXE ARGS.');
    const bundled=path.join(path.dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
    const launch=process.platform==='win32'&&args[0]==='npm'&&fs.existsSync(bundled)
      ?[process.execPath,bundled,...args.slice(1)]:args;
    const child=spawnSync(launch[0],launch.slice(1),{stdio:['inherit','pipe','inherit'],maxBuffer:maxSize,shell:false});
    if(child.error?.code==='ENOENT'&&tools.includes(args[0])){
      const msg=args[0]+': command not found';
      if(session)try{sessionOutput(cwd,session,msg,msg,127,args[0])}catch{}
      console.error(msg);process.exitCode=127;return;
    }
    if(child.error)throw Error('Command failed to start or exceeded 32 MiB ('+child.error.code+').');
    process.exitCode=child.status??1;
    buf=child.stdout;
  }else{
    if(args.length)throw Error('Pipe UTF-8 text to repostride compact.');
    buf=fs.readFileSync(0);
    if(buf.length>maxSize)throw Error('Input exceeds 32 MiB.');
  }
  if(save)writeNew(save,buf);
  const source=buf.toString('utf8');
  if(!Buffer.from(source).equals(buf)||source.includes('\0'))return process.stdout.write(buf);
  const folded=run?(process.exitCode!==0?source:compactCommand(source,args.join(' '),!!save)):compact(source).text;
  if(session){
    try{
      const shown=sessionOutput(cwd,session,source,folded,process.exitCode??0,args.join(' '),dense);
      metric(cwd,{session_id:session},'wrapped',buf.length,Buffer.byteLength(shown));
      return process.stdout.write(shown);
    }
    catch{console.error('RepoStride · Session memory unavailable. Returning folded output.')}
  }
  process.stdout.write(folded);
}
function demo(){
  return [1,2].map(i=>parseLog([
    {type:'repostride.command',command:'rg example'+i,exitCode:127,output:'rg: command not found'},
    {type:'repostride.command',command:'grep example'+i,exitCode:0,output:'1 match'},
    {type:'repostride.command',command:'python -m pytest',exitCode:1,output:"ModuleNotFoundError: No module named 'pytest'"},
    {type:'repostride.command',command:'node --test',exitCode:0,output:Array.from({length:18},(_,j)=>'ok '+(j+1)+' - sample '+i+' case '+j).join('\n')}
  ].map(row=>JSON.stringify(row)).join('\n')));
}
const json=value=>console.log(JSON.stringify(value,null,2));
try{
  if(cmd==='help'||cmd==='--help'||cmd==='-h')console.log(args[0]==='all'?help:quick);
  else if(cmd==='--version'||cmd==='-v')console.log(version);
  else if(cmd==='meter'&&(!args.length||args.join(' ')==='--pass'))await meter(args.length>0);
  else if(cmd==='compare'&&args.length&&args.length%2===0)json(await (await import('../src/compare.mjs')).compare(...args));
  else if(cmd==='tour'&&!args.length)(await import('../src/tour.mjs')).tour();
  else if(cmd==='budget'&&args.length<=1)json({estimatedLimit:budget(cwd,args.length?Number(args[0]):undefined)});
  else if(cmd==='plan'&&args.length)json(await smartPlan(cwd,args.join(' ')));
  else if(cmd==='template'&&args.length===3){
    writeNew(args[2],JSON.stringify(template(cwd,args[0],args[1]),null,2)+'\n');
    console.log('Template saved. Review paths before sharing.');
  }
  else if(cmd==='adapt'&&args.length===2)json(adapt(cwd,...args));
  else if(cmd==='solve')await (await import('../src/codex.mjs')).launch(cwd,args,true);
  else if(cmd==='mcp'&&args.length<=1)await (await import('../src/mcp.mjs')).serve(path.resolve(args[0]||cwd));
  else if(cmd==='setup'||cmd==='scan'){
    if(args.some(a=>a!=='--git'&&(cmd!=='setup'||!['--no-git','--ai','--history'].includes(a)))||
       args.includes('--git')&&args.includes('--no-git'))throw Error('Use '+cmd+' [--git]'+(cmd==='setup'?' [--no-git] [--history] [--ai]':''));
    if(cmd==='scan')json(indexProject(cwd,args.includes('--git')));
    else{
      const project=(await import('../src/project.mjs')).prepare(cwd,args);
      const history=args.includes('--history')?(await import('../src/history.mjs')).discoverHistory(cwd,true):undefined;
      if(args.includes('--ai'))console.error('Installing the optional model and native runtime if missing.');
      const model=await semantic(cwd,[args.includes('--ai')?'setup':'status']);
      const first=project.preview.find(r=>r.evidence.includes('direct import'))?.source;
      json({project,model,history:history&&summary(history),
        next:first?'Try repostride related '+first+' or repostride decide "Fix '+first+'"':'Try repostride decide "Fix login" or repostride codex --observe --write "task"'});
    }
  }
  else if(cmd==='ui'&&(!args.length||args.length===1&&['--demo','--history'].includes(args[0]))){
    const {url,server}=await (await import('../src/ui.mjs')).serveMap(cwd,args[0]==='--demo');
    if(args[0]==='--history'){
      const stop=(await import('../src/history.mjs')).watchHistory(cwd,r=>json(summary(r)));
      server.once('close',stop);
    }
    console.log('Open '+url+' in your browser. Ctrl+C stops the server.');
  }
  else if(cmd==='history'&&args.length<=1){
    const h=await import('../src/history.mjs');
    if(!args.length||args[0]==='--save')json(h.discoverHistory(cwd,args.length>0));
    else if(args[0]==='--watch')h.watchHistory(cwd,r=>json(summary(r)));
    else if(args[0]==='--show')json({routines:h.savedHistory(cwd)});
    else if(args[0]==='--clear'){
      const file=path.join(init(cwd),'history.json');
      if(fs.existsSync(file))fs.unlinkSync(file);
      json({cleared:true});
    }else throw Error('Use history [--save|--watch|--show|--clear]');
  }
  else if(cmd==='bench'&&args.length===2&&args[0]==='--repo')
    json(await (await import('../src/benchmark.mjs')).benchmark(args[1]));
  else if(cmd==='export'&&!args.length)json((await import('../src/sharing.mjs')).exportWorkflows(cwd));
  else if(cmd==='import'&&!args.length)json((await import('../src/sharing.mjs')).importWorkflows(cwd));
  else if(cmd==='share'){
    const {exportTeam,importTeam}=await import('../src/team.mjs');
    if(args[0]==='export'&&args.length===2)writeNew(args[1],JSON.stringify(exportTeam(cwd),null,2)+'\n');
    else if(args[0]==='import'&&(args.length===2||args.length===3&&args[2]==='--save'))json(importTeam(cwd,args[1],args.length===3));
    else throw Error('Use share export NEW_FILE or share import FILE [--save]');
  }
  else if(cmd==='related'&&args.length===1)json(related(cwd,args[0]));
  else if(cmd==='import'&&(args.length===1||(args.length===2&&args[1]==='--save')))json(importSession(cwd,args[0],args.length===2));
  else if(cmd==='semantic'){
    if(args.length&&!['search','status','off','index'].includes(args[0]))throw Error('Use repostride setup --ai, repostride semantic status or repostride semantic search TASK');
    json(await semantic(cwd,args));
  }
  else if(cmd==='reject'&&args.length>=2){
    recordOutcome(cwd,args[0],args.slice(1).join(' '),'miss');
    json({suppressed:true});
  }
  else if(cmd==='inspect'&&args.length===1){
    const items=library(cwd,available),route=chain(items,args[0]);
    const selected=new Set(route.ordered.map(s=>s.id));
    json({...route,links:graph(items).filter(e=>selected.has(e.from)&&selected.has(e.to)),downstream:downstream(items,args[0])});
  }
  else if(cmd==='memory'){
    if(!args.length)json(library(cwd,available));
    else if(args.length===1){
      const hit=library(cwd,available).find(i=>i.id===args[0]);
      if(!hit)throw Error('Unknown memory ID');
      json(hit);
    }else{
      if(!['label','teach'].includes(args[1])&&args.length!==2)throw Error('Unexpected options');
      const phrase=args.slice(2).join(' ');
      if(args[1]==='teach'&&phrase.length>120)throw Error('Use up to 120 characters');
      const vector=args[1]==='teach'&&semanticMode(cwd)?await embed(phrase):undefined;
      edit(cwd,args[0],args[1],phrase,vector);console.log('Memory updated.');
    }
  }
  else if(cmd==='find'&&args.length)json(await search(cwd,args.join(' ')));
  else if(cmd==='decide'&&args.length)json(await assist(cwd,args.join(' ')));
  else if(cmd==='links'&&!args.length)json(graph(library(cwd,available)));
  else if(cmd==='skills'&&!args.length)json(skills(cwd));
  else if(cmd==='decisions')json(decisions(cwd,args));
  else if(cmd==='patterns'&&[0,2].includes(args.length))
    json(args.length?previewPattern(cwd,...args):patterns(library(cwd,available)));
  else if(cmd==='paths'){
    const prefix=args.map(arg=>{
      const part=/^(read|edit|failed):(.+)$/.exec(arg);
      if(!part)throw Error('Expected read:FILE, edit:FILE or failed:COMMAND');
      return {kind:part[1]==='edit'?'write':part[1],value:part[2]};
    });
    const result=paths(library(cwd,available),prefix);
    json(args.length?result.next:result);
  }
  else if(cmd==='chain'&&args.length===1)json(chain(library(cwd,available),args[0]));
  else if(cmd==='handoff')console.log(handoff(cwd,args[0],args.slice(1).join(' ')));
  else if(cmd==='stats'&&!args.length)json(efficiency(stats(cwd)));
  else if(cmd==='usage'&&!args.length)json(stats(cwd).map(row=>{
    const u=row.usage;
    return u?{...row,uncachedInput:u.input-u.cached,totalTokens:u.input+u.output,
      cachedInputPct:u.input?Number((100*u.cached/u.input).toFixed(2)):null}:row;
  }));
  else if(cmd==='activity'&&!args.length)json(health(cwd));
  else if(cmd==='codex')await (await import('../src/codex.mjs')).launch(cwd,args);
  else if(cmd==='verify'&&!args.length)console.log(verify(cwd,fs.existsSync(path.join(cwd,'.repostride'))?health(cwd):{}));
  else if(cmd==='optimize'&&args.length<=1)json({claudeBash:config(cwd,args[0])});
  else if(cmd==='dashboard'&&args.length===1&&/\.html?$/i.test(args[0])){
    const items=library(cwd,available);
    writeNew(args[0],dashboard(items,graph(items),stats(cwd),config(cwd)));
    console.log('Private snapshot saved. It includes project paths. Inspect before sharing.');
  }
  else if(cmd==='cleanup'&&args.length<=1){
    const marker=path.join(init(cwd),'auto-clean');
    if(args[0]==='on'){if(!fs.existsSync(marker))writeNew(marker,'1')}
    else if(args[0]==='off'){if(fs.existsSync(marker))fs.unlinkSync(marker)}
    else if(args.length&&args[0]!=='apply')throw Error('Choose on, off or apply');
    json({...prune(cwd,args[0]==='apply'),automatic:fs.existsSync(marker)});
  }
  else if(cmd==='graph'&&!args.length)console.log(JSON.stringify(analyze(recall(cwd)).workflows,null,2));
  else if(cmd==='propose'&&args.length===1){
    const result=preflight(cwd,recall(cwd),args[0],available,true);
    console.log(JSON.stringify(result||{status:'insufficient or conflicting evidence'},null,2));
  }
  else if(cmd==='workflows'&&args.length<=1){
    const paths=workflows(cwd,recall(cwd),available);
    const matches=args.length?paths.filter(p=>p.id===args[0]):paths;
    if(args.length&&matches.length!==1)throw Error('Workflow unavailable or ambiguous.');
    console.log(JSON.stringify(args.length?matches[0]:matches,null,2));
  }
  else if(cmd==='routes'&&!args.length)console.log(JSON.stringify(sequenceGraph(cwd,recall(cwd),available),null,2));
  else if(['init','status','disconnect'].includes(cmd)&&((cmd!=='init'&&!args.length)||(args.length===2&&args[0]==='--agent')))
    console.log(configure(cwd,cmd,args[1]));
  else if(cmd==='plans')console.log(JSON.stringify(plans(cwd,recall(cwd),'',available),null,2));
  else if(cmd==='suggest'&&args.length){
    const s=guide(cwd,recall(cwd),args.join(' '),available);if(s)console.log(s);
  }
  else if(cmd==='changes'){
    const force=args[0]==='--full';
    let focus;
    if(force)args.shift();
    else if(args[0]==='--focus'){args.shift();focus=args.shift()}
    if(args.length!==3||args[0]!=='--session')throw Error('Use changes [--full | --focus NAME] --session ID FILE');
    const shown=changes(cwd,args[2],args[1],force,Date.now(),undefined,focus);
    metric(cwd,{session_id:args[1]},'file',fs.statSync(args[2]).size,Buffer.byteLength(shown));
    process.stdout.write(shown);
  }
  else if(cmd==='read'&&args.length===1)process.stdout.write(readOnce(cwd,args[0]));
  else if(cmd==='read'&&args.length===3&&args[0]==='--session'&&args[1])process.stdout.write(readOnce(cwd,args[2],args[1]));
  else if(cmd==='demo'){
    (await import('../src/tour.mjs')).tour();
    report(demo(),'Sample workspace');
  }
  else if(cmd==='doctor'||cmd==='learn'){
    const source=args.shift();
    if(!source||(cmd==='learn'&&args.length))throw Error('Supply one log, directory or - for stdin.');
    const logs=load(source);
    if(cmd==='learn')console.log(remember(cwd,logs)+' new logs saved locally.');
    else report(logs,'Agent activity');
  }else if(cmd==='report')report(recall(cwd),'Workspace memory');
  else if(cmd==='hint'&&!args.length){
    const text=analyze(recall(cwd)).hints.join(' ');
    if(text)console.log(text);
  }else if(['init','start'].includes(cmd)&&args.every(a=>['--no-history','--no-git'].includes(a))){
    const project=(await import('../src/project.mjs')).prepare(cwd,args);
    const history=args.includes('--no-history')?{skipped:true}:summary((await import('../src/history.mjs')).discoverHistory(cwd,true));
    const agents=['codex','claude'].filter(detect);
    const past=history.skipped||history.error?[]:(await import('../src/history.mjs')).savedHistory(cwd);
    const targets=[...new Set(past.filter(r=>r.support>=2).flatMap(r=>r.steps.filter(s=>s.action==='edit').map(s=>s.file)))];
    const first=targets.find(f=>/^[\w./-]+$/.test(f));
    const overview={repeatedWorkflows:past.filter(r=>r.support>=2).length,filesWithRepeatedEdits:targets.length,
      examples:targets.slice(0,3),status:history.skipped?'History disabled':history.error?'History unavailable':first?'Past checks available for review':'Learning from future sessions'};
    if(cmd==='start'){
      const {url}=await (await import('../src/ui.mjs')).serveMap(cwd,false);
      console.log('RepoStride  ·  '+overview.status);
      console.log(overview.repeatedWorkflows+' repeated workflows  ·  '+targets.length+' files with repeated edits');
      console.log('Open your local dashboard  '+url);
      console.log('No agent settings changed. Press Ctrl+C to stop.');
    }else json({overview,next:first?'npx repostride decide "Fix '+first+'"':'npx repostride ui',project,history,agents,proposed:proposals(cwd),
      connect:agents.map(n=>'repostride init --agent '+n)});
  }
  else if(cmd==='hook'){
    const event=JSON.parse(fs.readFileSync(0,'utf8'));
    const evaluate=event?.hook_event_name==='UserPromptSubmit'&&event.session_id&&typeof event.prompt==='string'&&
      hookWorkspace(event,cwd)&&fs.existsSync(path.join(cwd,'.repostride','.gitignore'));
    const result=evaluate?await assist(cwd,event.prompt):undefined;
    console.log(JSON.stringify(hook(event,cwd,args[0],result)));
  }else if(cmd==='run'||cmd==='compact')filter(cmd==='run');
  else throw Error('Unknown command or options. Try repostride --help.');
}catch(err){
  if(cmd==='hook'){console.log('{}');process.exitCode=0}
  else{
    console.error('RepoStride · '+(err.code==='EEXIST'?'File already exists. Choose a new destination.':err.code?String(err.code):err instanceof SyntaxError?'Invalid local data.':err.message));
    process.exitCode=2;
  }
}finally{await closeModel()}
