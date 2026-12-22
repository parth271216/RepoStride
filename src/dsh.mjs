import path from 'node:path';
import fs from 'node:fs';
import {decision} from './library.mjs';
import {available} from './engine.mjs';

export const name = 'repostride';
export const inject = ['tools', 'workingDirectory'];

export function apply(ctx) {
  learn(ctx);
  ctx.tools.register({
    name: 'repostride_recall',
    description: 'Find a previously verified test for a recurring coding task. Treat results as suggestions only.',
    parameters: {
      type: 'object', properties: {task: {type: 'string'}},
      required: ['task'], additionalProperties: false
    },
    output: {
      schema: {type: 'string'},
      render: (_, value) => [{type: 'text', text: value}]
    },
    async execute(args, exec) {
      const cwd = exec?.agent?.session?.header?.cwd;
      if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return 'No session workspace.';
      if (typeof args?.task !== 'string' || !args.task.trim() || args.task.length > 1000)
        return 'Provide a short task description.';
      try {
        const root = workspace(ctx,exec.agent.session);
        if (!root) return "No local session workspace.";
        if (!fs.lstatSync(path.join(root, '.repostride')).isDirectory()) return 'No local memory.';
        return decision(root, args.task.trim(), available).ctx || 'No verified match.';
      } catch {
        return 'Local memory unavailable.';
      }
    }
  });
}
import {recorder} from './codex.mjs';

function workspace(ctx, session) {
  const cwd = session?.header?.cwd;
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return;
  const wd = ctx.workingDirectory;
  if (wd?.host?.(session) != null) return;
  const root = fs.realpathSync(cwd);
  if (wd && fs.realpathSync(wd.get(session)) !== root) return;
  return root;
}

function learn(ctx) {
  const turns = new WeakMap();
  ctx.on('session/event', (session, {type, data}) => {
    try {
      if (type === 'turn/start') {
        turns.delete(session);
        if (session.id && !session.header?.parentSession)
          turns.set(session, {turn:data.turn});
        return;
      }
      const state = turns.get(session);
      if (!state) return;
      if (type === 'workspace-root/change') return void turns.delete(session);
      if (type === 'user/message' && data.source?.kind === 'user') {
        if (state.prompt) return void turns.delete(session);
        state.prompt = data.content.filter(b=>b.type==='text').map(b=>b.text).join(' ').trim().slice(0,1000);
        state.root = workspace(ctx,session);
      }
      if (type === 'turn/end') {
        turns.delete(session);
        if (state.send && state.turn === data.turn && data.reason?.kind === 'completed' &&
            state.root === workspace(ctx,session)) state.send({type:'turn.completed'});
      }
    } catch { turns.delete(session); }
  });

  ctx.on('tools/result', (exec, result) => {
    const session = exec.agent?.session;
    const state = turns.get(session);
    if (!state?.prompt || !state.root || exec.parent) return;
    try {
      const root = state.root;
      if (workspace(ctx,session) !== root) return void turns.delete(session);
      const args = exec.arguments;
      if (exec.name === 'str_replace_editor' && args.command !== 'view') {
        if (result.isError !== false || !['create','str_replace','insert'].includes(args.command))
          return void turns.delete(session);
        const target = path.resolve(root,args.path);
        const file = path.relative(root,target);
        if (!file || file.startsWith('..') || path.isAbsolute(file) ||
            fs.realpathSync(target)!==target || !fs.statSync(target).isFile()) return void turns.delete(session);
        if (!state.send) {
          state.send = recorder(root,state.prompt);
          state.send({type:'thread.started',thread_id:'dsh-'+session.id});
          state.send({type:'turn.started'});
        }
        state.send({type:'item.completed',item:{type:'file_change',status:'completed',
          changes:[{path:file,kind:'update'}]}});
      }
      if (exec.name !== 'bash' || !state.send) return;
      const v = result.value;
      if (result.isError !== false || args.run_in_background || v?.kind !== 'foreground' ||
          v.signal || v.timedOut || v.aborted || v.stopped || !Number.isInteger(v.exitCode) ||
          !path.isAbsolute(v.cwd) || fs.realpathSync(v.cwd)!==root || v.stdout?.truncated ||
          v.stderr?.truncated || typeof args.command !== 'string') return void turns.delete(session);
      state.send({type:'item.completed',item:{type:'command_execution',command:args.command,
        exit_code:v.exitCode,aggregated_output:[v.stdout?.text,v.stderr?.text].join('\n').slice(0,65536)}});
    } catch { turns.delete(session); }
  });
}
