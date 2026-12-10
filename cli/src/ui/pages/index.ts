import { config } from './config.js';
import { health } from './health.js';
import { newWorkspace } from './newWorkspace.js';
import { sessions } from './sessions.js';
import { settings } from './settings.js';
import { render, type Ctx, type Page } from './shell.js';
import { systems } from './systems.js';
import { overview, services } from './workspace.js';
import { workspaces } from './workspaces.js';

const fixed: Record<string, Page> = { '/': workspaces, '/sessions': sessions, '/systems': systems, '/health': health, '/new': newWorkspace, '/settings': settings, '/config': config };

// A trailing slash names the same page.
export function pageFor(pathname: string, ctx: Ctx): string | undefined {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const ws = /^\/ws\/[^/]+(\/services)?$/.exec(p);
  const page = Object.hasOwn(fixed, p) ? fixed[p] : ws ? (ws[1] ? services : overview) : undefined;
  return page && render(page, ctx);
}

export const notFound = (ctx: Ctx): string =>
  render({ title: 'Not found', nav: '', body: '<main><p class="empty">No page at this address. <a data-go="/" href="/">Workspaces</a></p></main>', script: '' }, ctx);
