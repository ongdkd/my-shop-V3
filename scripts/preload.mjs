// Speed: each page lists its scripts at the end of <body>, and a browser that fetches
// them one after another waits ~0.45 s per file before anything shows. This writes,
// in <head> after the stylesheets, a hint for every one of those scripts so they all download at
// once (they still run in the same order, at the same place, as before), plus early
// connections to Supabase and Cloudinary.
//   node scripts/preload.mjs          rewrite the blocks (after changing a ?v= or a script)
//   node scripts/preload.mjs --check  fail if a block is out of date (npm run check)
import { readFile, writeFile } from 'node:fs/promises';

const PAGES = ['index.html', 'status.html', 'pos.html', 'admin.html', 'admin-login.html'];
const START = '<!-- preload: written by scripts/preload.mjs -->';
const END = '<!-- /preload -->';
const check = process.argv.includes('--check');
let stale = [];

for (const page of PAGES) {
  const raw = await readFile(new URL('../' + page, import.meta.url), 'utf8');
  const nl = raw.includes('\r\n') ? '\r\n' : '\n';
  const html = raw.replace(/\r\n/g, '\n');
  const body = html.slice(html.indexOf('<body'));
  const tags = [...body.matchAll(/<script\b([^>]*)\bsrc="([^"]+)"([^>]*)><\/script>/g)].map((m) => {
    const attrs = m[1] + m[3];
    const sri = attrs.match(/integrity="([^"]+)"/);
    return '<link rel="preload" as="script" href="' + m[2] + '"' +
      (sri ? ' integrity="' + sri[1] + '" crossorigin="anonymous"' : /crossorigin/.test(attrs) ? ' crossorigin="anonymous"' : '') + '>';
  });
  const block = [START,
    '<link rel="preconnect" href="https://hbboruauvxywsklffmhn.supabase.co" crossorigin>',
    '<link rel="preconnect" href="https://res.cloudinary.com">',
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
    ...tags, END].join('\n');
  let next;
  // After the stylesheets (they come first: nothing paints without them), before the first
  // script file in <head> (which holds up the page while it loads), else before </head>
  const head = html.slice(0, html.indexOf('</head>'));
  const cleanHead = head.includes(START) ? head.slice(0, head.indexOf(START)) + head.slice(head.indexOf(END) + END.length + 1) : head;
  const rest = html.slice(html.indexOf('</head>'));
  const at = cleanHead.search(/<script\b[^>]*\bsrc=/);
  next = at < 0 ? cleanHead + block + '\n' + rest : cleanHead.slice(0, at) + block + '\n' + cleanHead.slice(at) + rest;
  if (next === html) continue;
  if (check) stale.push(page);
  else await writeFile(new URL('../' + page, import.meta.url), next.replace(/\n/g, nl));
}
if (stale.length) {
  console.error('preload hints out of date in ' + stale.join(', ') + ': run  node scripts/preload.mjs');
  process.exit(1);
}
console.log(check ? 'preload hints up to date' : 'preload hints written');
