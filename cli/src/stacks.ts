import fs from 'node:fs';
import path from 'node:path';
import { claudeDir, cliJs, defaultStack, expand, Fail, fail, humanOnly, loadStack, packageSkills, stackDef, stacks, updateMachine, win, type Opts, type Result, type StackConfig } from './core.js';
import { isObj, say, warn, type Json } from './output.js';
import { isCode, isDir, samePath } from './proc.js';

export async function stacksCmd(o: Opts): Promise<Result> {
  const [verb, arg] = o.pos;
  if (verb === undefined) {
    const all = stacks();
    const def = all.size > 0 ? defaultStack() : undefined;
    const width = Math.max(0, ...[...all.keys()].map((n) => n.length));
    for (const [name, dir] of all) say(`${name.padEnd(width)}  ${dir}${name === def ? '  (default)' : ''}`);
    const conf = (name: string): StackConfig | undefined => {
      try {
        return stackDef(name);
      } catch {
        return undefined;
      }
    };
    return { data: [...all].map(([name, dir]) => {
      const s = conf(name);
      return { name, path: dir, default: name === def, repos: s?.repos.map((r) => ({ folder: r.folder, base: r.base })) ?? null,
        idPattern: s?.idPattern.source ?? null, idMax: s?.idMax ?? null };
    }) };
  }
  if ((verb === 'add' || verb === 'rm') && arg !== undefined) humanOnly(`stackfork stacks ${verb}`);
  if (verb === 'add' && arg !== undefined) return add(path.resolve(expand(arg)), o.one('--name'));
  if (verb === 'rm' && arg !== undefined && o.one('--name') === undefined) return remove(arg);
  throw new Fail('usage: stackfork stacks [add <stack folder> [--name <name>] | rm <name>]', 'usage');
}

function add(dir: string, wanted: string | undefined): Result {
  const name = wanted ?? path.basename(dir).toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(name)) fail(`invalid stack name '${name}': lowercase letters, digits, '.', '_' and '-' (--name <name>)`, 'usage');
  if (!isDir(dir)) fail(`${dir} is not a folder`, 'not-found');
  const s = loadStack(name, dir);
  for (const [n, d] of stacks()) {
    if (n === name && !samePath(d, dir)) fail(`stack '${name}' is ${d} (stackfork stacks rm ${name} first, or --name <other>)`, 'exists');
    if (n !== name && samePath(d, dir)) fail(`${dir} is already stack '${n}'`, 'exists');
  }
  updateMachine((j) => {
    const registered = isObj(j.stacks) ? j.stacks : (j.stacks = {});
    registered[name] = dir;
    if (typeof j.default !== 'string' || !stacks().has(j.default)) j.default = name;
  });
  say(`stack ${name}: ${dir}`);
  const skills: string[] = [];
  // The package's own skills come with the first stack, and with any later add that finds them missing.
  const own = packageSkills.map((n) => path.resolve(path.dirname(cliJs), '..', 'skills', n)).filter(isDir);
  for (const skill of [...own, ...s.skills.map((k) => path.resolve(dir, k))]) {
    if (!isDir(skill)) {
      warn('not-found', `skill ${skill} is not a folder`);
      continue;
    }
    const at = link(skill);
    if (at === undefined) continue;
    skills.push(at);
    say(`skill ${at} -> ${skill}`);
  }
  return { data: { name, path: dir, skills } };
}

function remove(name: string): Result {
  const all = stacks();
  const dir = all.get(name) ?? fail(`no stack '${name}' (stackfork stacks lists them)`, 'no-stack');
  let skills: string[] = [];
  try {
    skills = loadStack(name, dir).skills.map((k) => path.resolve(dir, k));
  } catch (e) {
    if (!(e instanceof Fail)) throw e;
  }
  updateMachine((j) => {
    if (isObj(j.stacks)) delete j.stacks[name];
    if (j.default === name) {
      const next = [...all.keys()].find((n) => n !== name);
      if (next === undefined) delete j.default;
      else j.default = next;
    }
  });
  say(`removed stack ${name} (its workspaces stay: stackfork rm <id>)`);
  const unlinked = skills.filter(unlink).map((skill) => path.join(skillsDir(), path.basename(skill)));
  for (const at of unlinked) say(`removed skill ${at}`);
  return { data: { name, skills: unlinked } };
}

function skillsDir(): string {
  return path.join(claudeDir(), 'skills');
}

// A copy where no link can be made carries this file, so a later add or rm knows the folder is its own.
const copyMark = '.stackfork-copy';

// A junction on Windows needs no developer mode. Only a link to this skill, to nothing or to the same skill of
// another install is replaced; anything else there is the user's.
function link(skill: string): string | undefined {
  const at = path.join(skillsDir(), path.basename(skill));
  const st = fs.lstatSync(at, { throwIfNoEntry: false });
  if (st?.isSymbolicLink() && ours(at, skill)) fs.unlinkSync(at);
  else if (st?.isDirectory() && fs.existsSync(path.join(at, copyMark))) fs.rmSync(at, { recursive: true, force: true });
  else if (st) {
    warn('exists', `${at} exists and is not a stackfork link; skill ${skill} not linked`);
    return undefined;
  }
  fs.mkdirSync(path.dirname(at), { recursive: true });
  try {
    fs.symlinkSync(skill, at, win ? 'junction' : 'dir');
  } catch (e) {
    if (!isCode(e, 'EPERM', 'EACCES', 'ENOTSUP', 'EINVAL')) throw e;
    fs.cpSync(skill, at, { recursive: true });
    fs.writeFileSync(path.join(at, copyMark), skill);
  }
  return at;
}

function ours(at: string, skill: string): boolean {
  if (!fs.existsSync(at)) return true;
  const target = real(at);
  if (samePath(target, real(skill))) return true;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(target, '..', '..', 'package.json'), 'utf8')) as Json;
    return packageSkills.includes(path.basename(target)) && path.basename(target) === path.basename(skill) && isObj(pkg) && pkg.name === 'stackfork';
  } catch {
    return false;
  }
}

function unlink(skill: string): boolean {
  const at = path.join(skillsDir(), path.basename(skill));
  const st = fs.lstatSync(at, { throwIfNoEntry: false });
  if (st?.isSymbolicLink()) {
    const target = fs.existsSync(at) ? real(at) : path.resolve(path.dirname(at), fs.readlinkSync(at));
    if (!samePath(target, real(skill))) return false;
    fs.unlinkSync(at);
    return true;
  }
  if (st?.isDirectory() && fs.existsSync(path.join(at, copyMark)) && samePath(fs.readFileSync(path.join(at, copyMark), 'utf8'), skill)) {
    fs.rmSync(at, { recursive: true, force: true });
    return true;
  }
  return false;
}

function real(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}
