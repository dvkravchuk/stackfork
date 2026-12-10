// What the UI may run. Each command lists its flags (a pattern for the value, or true for a switch) and its
// positionals, each with a pattern; rest is the pattern for any positionals after those. No positional or value may
// start with '-', so none can pass for a flag. A flag in maybe takes its value only when a word follows it. A kind can
// follow from the arguments: a dry run is a read.
export type Kind = 'read' | 'run' | 'job';
type Rule = {
  pos: RegExp[]; rest?: RegExp; min?: number; flags?: Record<string, RegExp | true>; many?: string[]; maybe?: string[];
  kind: Kind | ((pos: string[], flags: Set<string>) => Kind); stdin?: true;
};

const id = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const name = /^[A-Za-z0-9_.][A-Za-z0-9._:-]{0,127}$/;
// The branch follows git's ref-name rules, so a bad one fails here and not after the fetch.
const base = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}=(?!HEAD$|.*(\.\.|\/\/|\/\.|\.lock(\/|$)|[./]$))[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;
const session = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const folder = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const text = /^[^-\n][^\n]{0,1023}$/;
const module = /^(stack|ports|targets|playwright|sessions)$/;
// Not open.<name> or agent: those hold commands that sfk open runs.
const key = /^(ui\.theme|ui\.port|default|ports\.(start|windowSize|maxWindows))$/;
const value = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const stack = { '--stack': id };
const file = /^(stack|services|externals|personal|secrets\.example)\.jsonc$/;
// <service>.<dependency>=<target>, or = alone for back to the default.
const assignment = /^[A-Za-z0-9_][\w-]{0,127}\.[\w.-]{1,128}=[\w.-]{0,64}$/;
const plan = { '--dry-run': true, '--expect': /^[0-9a-f]{16}$/ } as const;
const dryRead = (_: string[], flags: Set<string>): Kind => (flags.has('--dry-run') ? 'read' : 'job');

const rules: Record<string, Rule> = {
  ls: { pos: [id], flags: { '--running': true, '--git': true, '--diff': folder, ...stack }, kind: 'read' },
  doctor: { pos: [], flags: { '--cached': true, '--cached-only': true, '--ext': name, ...stack }, kind: 'read' },
  check: { pos: [id], flags: { '--explain': name, ...stack }, kind: 'read' },
  ext: { pos: [name], flags: { '--copy': true, '--secrets': true, ...stack }, kind: 'run' },
  new: { pos: [id], min: 1, flags: { '--base': base, ...stack }, many: ['--base'], kind: 'job' },
  up: { pos: [id], flags: plan, kind: dryRead },
  down: { pos: [id], flags: plan, kind: dryRead },
  rm: { pos: [id], min: 1, flags: plan, kind: dryRead },
  targets: { pos: [id], rest: assignment, min: 1, kind: (pos) => (pos.length > 1 ? 'run' : 'read') },
  open: { pos: [id], flags: { '--claude': true, '--session': session, '--new': true, '--code': folder, '--dashboard': true, '--app': name, '--logs': name, '--chrome': true }, maybe: ['--code'], kind: 'run' },
  sessions: { pos: [id], flags: { '--archived': true }, kind: 'read' },
  stacks: { pos: [], kind: 'read' },
  modules: { pos: [], kind: 'read' },
  'modules enable': { pos: [module], min: 1, kind: 'run' },
  'modules disable': { pos: [module], min: 1, kind: 'run' },
  'modules check': { pos: [module], min: 1, kind: 'run' },
  settings: { pos: [], kind: 'read' },
  'settings get': { pos: [key], kind: 'read' },
  'settings set': { pos: [key, value], min: 2, kind: 'run' },
  'config get': { pos: [/^(stack|services|externals|personal|secrets\.example|secrets)\.jsonc$/], min: 1, kind: 'read' },
  'config write': { pos: [file], min: 1, flags: { '--expect': /^([0-9a-f]{16}|none)$/, '--dry-run': true }, kind: 'run', stdin: true },
  'config edit': { pos: [file], min: 1, flags: { '--expect': /^([0-9a-f]{16}|none)$/, '--dry-run': true }, kind: 'run', stdin: true },
  'config secret': { pos: [/^[A-Za-z0-9_.-]{1,128}$/], min: 1, flags: { '--remove': true, '--cs': true }, kind: 'run', stdin: true },
};

// aspire --ws <id> resource <name> <command> [--value <v>], or aspire --ws <id> logs <name>.
function aspireOk(a: string[]): boolean {
  if (a[1] !== '--ws' || !id.test(a[2] ?? '') || !name.test(a[4] ?? '')) return false;
  if (a[3] === 'logs') return a.length === 5;
  return a[3] === 'resource' && /^[a-z][a-z0-9-]{0,63}$/.test(a[5] ?? '') && (a.length === 6 || (a.length === 8 && a[6] === '--value' && text.test(a[7]!)));
}

// The command's kind, or why it is refused.
export function allow(argv: unknown): { kind: Kind; aspire: boolean; stdin: boolean } | string {
  if (!Array.isArray(argv) || argv.length === 0 || argv.length > 40) return 'argv must be a list of 1 to 40 strings';
  if (argv.some((a) => typeof a !== 'string' || a.length > 1024)) return 'argv must be a list of strings';
  const a = argv as string[];
  if (a[0] === 'aspire') return aspireOk(a) ? { kind: 'run', aspire: true, stdin: false } : 'aspire takes only --ws <id> resource <name> <command> [--value <v>] or --ws <id> logs <name>';
  const two = `${a[0]} ${a[1]}`;
  const cmd = Object.hasOwn(rules, two) ? two : a[0]!;
  const rule = Object.hasOwn(rules, cmd) ? rules[cmd]! : undefined;
  if (rule === undefined) return `the UI does not run '${cmd}'`;
  const pos: string[] = [];
  const seen = new Set<string>();
  const rest = a.slice(cmd.split(' ').length);
  for (let i = 0; i < rest.length; i++) {
    const x = rest[i]!;
    if (!x.startsWith('-')) {
      pos.push(x);
      continue;
    }
    const f = rule.flags && Object.hasOwn(rule.flags, x) ? rule.flags[x] : undefined;
    if (f === undefined) return `the UI does not pass ${x} to ${cmd}`;
    if (seen.has(x) && !rule.many?.includes(x)) return `${x} given twice`;
    seen.add(x);
    if (f === true || (rule.maybe?.includes(x) && (rest[i + 1] ?? '-').startsWith('-'))) continue;
    if (!f.test(rest[++i] ?? '')) return `${x} needs a value like the CLI takes`;
  }
  if (pos.length < (rule.min ?? 0) || (rule.rest === undefined && pos.length > rule.pos.length)) return `${cmd} takes ${rule.min ?? 0} to ${rule.pos.length} arguments`;
  const bad = pos.find((p, i) => !(rule.pos[i] ?? rule.rest)!.test(p));
  if (bad !== undefined) return `'${bad}' is not an argument ${cmd} takes from the UI`;
  return { kind: typeof rule.kind === 'function' ? rule.kind(pos, seen) : rule.kind, aspire: false, stdin: rule.stdin === true };
}
