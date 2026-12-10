#!/usr/bin/env node
// Stands in for dist/cli.js in a copy of the build: `ui` runs the real UI, which spawns this file for every command;
// a --follow watcher logs to $FAKE_LOG.follow and runs on; any other command logs its argv, stack and stdin to $FAKE_LOG
// and answers with a result line.
import fs from 'node:fs';

const args = process.argv.slice(2);
if (args[0] === 'ui') {
  const { uiCmd } = await import('./ui/index.js');
  await uiCmd(args.slice(1).filter((a) => a !== '--json'));
} else if (args.includes('--follow')) {
  // A watcher: logged to $FAKE_LOG.follow with its pid, then running until killed.
  fs.appendFileSync(`${process.env.FAKE_LOG}.follow`, JSON.stringify({ argv: args, pid: process.pid }) + '\n');
  setInterval(() => {}, 60_000);
} else {
  // fd 0 is /dev/null unless the UI passed stdin (config write and config secret).
  const stdin = fs.readFileSync(0, 'utf8');
  fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ argv: args, stack: process.env.STACKFORK_STACK ?? null, ws: process.env.STACKFORK_WS ?? null, stdin }) + '\n');
  const line = (o) => console.log(JSON.stringify({ schema: 1, ...o }));
  if (args[0] === 'up' && process.env.FAKE_SLEEP) {
    line({ type: 'progress', step: 'aspire-start', status: 'start' });
    await new Promise((r) => setTimeout(r, Number(process.env.FAKE_SLEEP) * 1000));
  }
  if (args.includes('--json')) line({ type: 'result', command: args[0], data: { argv: args } });
  else console.log(`ran ${args.join(' ')}`);
}
