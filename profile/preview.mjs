import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'profile', 'config.json');
const CARDS_DIR = path.join(ROOT, 'profile', 'cards');
const PORT = Number(process.env.PORT || 4173);

function renderColumn(config, mode) {
  const isDark = mode === 'dark';
  const img = (name, alt, width) =>
    `<img src="/profile/cards/${name}-${mode}.svg" alt="${alt}" style="width:${width};display:block;border-radius:12px;">`;
  const pair = (a, b) => `<div class="pair">${a}${b}</div>`;
  const linkRow = (items) => `<div class="links">${items.join('')}</div>`;

  const projCards = config.projects.map(
    (p, i) => `<a href="${p.url}" target="_blank" rel="noopener noreferrer">${img(`project-${i + 1}`, p.name, '100%')}</a>`
  );
  const linkCards = config.links.map(
    (l, i) => `<a href="${l.url}" target="_blank" rel="noopener noreferrer">${img(`link-${i + 1}`, l.label, '100%')}</a>`
  );

  return `
    <section class="gh-frame ${isDark ? 'gh-dark' : 'gh-light'}" data-mode="${mode}">
      <div class="gh-bar">
        <span class="gh-repo">${config.username} / <strong>README.md</strong></span>
        <span class="gh-badge">${isDark ? 'Dark mode' : 'Light mode'}</span>
      </div>
      <div class="gh-body">
        ${img('header', `${config.fullName} header`, '100%')}
        ${img('about', 'About git log', '100%')}
        ${img('stack', 'Tech stack', '100%')}
        ${pair(img('stats', 'GitHub stats', '100%'), img('languages', 'Languages', '100%'))}
        ${img('streak', 'Contribution streak', '100%')}
        ${img('projects-heading', 'Projects heading', '100%')}
        ${pair(projCards[0], projCards[1])}
        ${pair(projCards[2], projCards[3])}
        ${linkRow(linkCards)}
        ${img('footer', 'Footer', '100%')}
      </div>
    </section>
  `;
}

function buildHtml(config) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${config.username} — GitHub README Preview</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px 16px 48px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      background: #0d1117;
      color: #e6edf3;
    }
    .toolbar {
      max-width: 960px;
      margin: 0 auto 20px;
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      justify-content: space-between;
    }
    .toolbar h1 { font-size: 14px; margin: 0; color: #e6edf3; font-weight: 600; }
    .toolbar .sub { color: #8b949e; font-size: 12px; }
    .btns { display: flex; gap: 8px; }
    button {
      background: #161b22;
      color: #e6edf3;
      border: 1px solid #30363d;
      border-radius: 6px;
      padding: 6px 12px;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }
    button.active {
      background: #ff6a13;
      border-color: #ff6a13;
      color: #120d0a;
      font-weight: 700;
    }
    .wrap {
      max-width: 920px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 28px;
    }
    .wrap.split {
      max-width: 1840px;
      flex-direction: row;
      align-items: flex-start;
    }
    .wrap.split .gh-frame { flex: 1; min-width: 0; }
    .gh-frame {
      border-radius: 8px;
      overflow: hidden;
      width: 100%;
    }
    .gh-dark { background: #0d1117; border: 1px solid #30363d; color: #e6edf3; }
    .gh-light { background: #ffffff; border: 1px solid #d0d7de; color: #1f2328; }
    .gh-bar {
      padding: 10px 16px;
      font-size: 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid currentColor;
      border-color: rgba(128,128,128,0.22);
    }
    .gh-badge {
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid rgba(128,128,128,0.35);
      font-size: 11px;
      opacity: 0.85;
    }
    .gh-body {
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .pair {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .links {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
    }
    a { text-decoration: none; display: block; }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <div class="toolbar">
    <div>
      <h1>${config.username}/README.md — Local Preview</h1>
      <div class="sub">GitHub README width (896px content) · Cards loop every 12s · Safety orange (#FF6A13 / #FF7A2E)</div>
    </div>
    <div class="btns">
      <button id="btn-both" class="active">Stacked (Dark + Light)</button>
      <button id="btn-dark">Dark only</button>
      <button id="btn-light">Light only</button>
      <button id="btn-split">Side by side</button>
      <button id="btn-reload">Replay animations</button>
    </div>
  </div>
  <main id="wrap" class="wrap">
    ${renderColumn(config, 'dark')}
    ${renderColumn(config, 'light')}
  </main>
  <script>
    const wrap = document.getElementById('wrap');
    const dark = document.querySelector('[data-mode="dark"]');
    const light = document.querySelector('[data-mode="light"]');
    const btns = ['btn-both', 'btn-dark', 'btn-light', 'btn-split'].map(id => document.getElementById(id));
    function setActive(id) {
      btns.forEach(b => b.classList.toggle('active', b.id === id));
    }
    document.getElementById('btn-both').onclick = () => {
      wrap.className = 'wrap';
      dark.classList.remove('hidden');
      light.classList.remove('hidden');
      setActive('btn-both');
    };
    document.getElementById('btn-dark').onclick = () => {
      wrap.className = 'wrap';
      dark.classList.remove('hidden');
      light.classList.add('hidden');
      setActive('btn-dark');
    };
    document.getElementById('btn-light').onclick = () => {
      wrap.className = 'wrap';
      dark.classList.add('hidden');
      light.classList.remove('hidden');
      setActive('btn-light');
    };
    document.getElementById('btn-split').onclick = () => {
      wrap.className = 'wrap split';
      dark.classList.remove('hidden');
      light.classList.remove('hidden');
      setActive('btn-split');
    };
    document.getElementById('btn-reload').onclick = () => {
      const t = Date.now();
      document.querySelectorAll('img').forEach(img => {
        const base = img.getAttribute('src').split('?')[0];
        img.setAttribute('src', base + '?t=' + t);
      });
    };
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/' || urlPath === '/index.html') {
      const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(buildHtml(config));
      return;
    }
    if (urlPath.startsWith('/profile/cards/') && urlPath.endsWith('.svg')) {
      const safeName = path.basename(urlPath);
      const filePath = path.join(CARDS_DIR, safeName);
      const data = await fs.readFile(filePath);
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(data);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  } catch (err) {
    res.writeHead(500);
    res.end(String(err));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`README preview running at http://127.0.0.1:${PORT}`);
});
