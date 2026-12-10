// Binds an AppHost folder's config as Microsoft.Extensions.Configuration does: keys ignore case, later files win.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const { parse } = createRequire(new URL('../cli/package.json', import.meta.url))('jsonc-parser');
const [cmd, appHostDir] = process.argv.slice(2);
if (cmd !== 'config') throw new Error(`unknown command ${cmd}`);

const cfg = new Map();
function add(file, optional) {
  const full = path.resolve(appHostDir, file);
  if (!fs.existsSync(full)) {
    if (optional) return;
    throw new Error(`The configuration file '${full}' was not found and is not optional.`);
  }
  const flat = (node, prefix) => {
    if (node !== null && typeof node === 'object') for (const [k, v] of Object.entries(node)) flat(v, prefix ? `${prefix}:${k}` : k);
    else cfg.set(prefix.toLowerCase(), node === null ? '' : String(node));
  };
  flat(parse(fs.readFileSync(full, 'utf8'), [], { allowTrailingComma: true }), '');
}
const get = (key) => cfg.get(key.toLowerCase());

add('appsettings.json', true);
add('appsettings.Workspace.json', true);
const local = get('Workspace:Secrets');
add(local || 'secrets.jsonc', !local);
add('appsettings.Workspace.json', true);

console.log(`Contract=${get('Workspace:Contract') ?? ''}`);
console.log(`Name=${get('Workspace:Name') ?? ''}`);
console.log(`PortStart=${Number(get('Workspace:PortStart') ?? 0)}`);
console.log(`ReposRoot=${get('Workspace:ReposRoot') ?? ''}`);
console.log(`Secrets=${local ?? ''}`);
console.log(`Range=${get('ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE') ?? ''}`);
console.log(`FromLocal=${get('ConnectionStrings:azurite') ?? ''}`);
