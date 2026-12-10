// Resolves *.slow.test to 127.0.0.1 one name at a time, 700 ms each: a resolver slower than Node's lookup threads keep up with.
import { createRequire } from 'node:module';

const dns = createRequire(import.meta.url)('node:dns');
const lookup = dns.lookup;
let queue = Promise.resolve();
dns.lookup = function (host, opts, cb) {
  if (typeof opts === 'function') [cb, opts] = [opts, {}];
  if (!String(host).endsWith('.slow.test')) return lookup.call(this, host, opts, cb);
  queue = queue.then(() => new Promise((r) => setTimeout(r, 700)));
  queue.then(() => (opts?.all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4)));
};
