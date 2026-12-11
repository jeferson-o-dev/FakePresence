'use strict';
// Discord Rich Presence personalizado — sem dependências (só Node 18+).
// Fala com o Discord desktop pelo IPC local (named pipe) e serve uma UI em http://127.0.0.1:3737

const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3737;
const HOST = '127.0.0.1';
const PRESETS_FILE = path.join(__dirname, 'presets.json');
const INDEX_FILE = path.join(__dirname, 'index.html');

/* ------------------------------------------------------------------ */
/* Cliente IPC do Discord                                              */
/* ------------------------------------------------------------------ */
const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };

class DiscordIPC {
  constructor(clientId) {
    this.clientId = clientId;
    this.socket = null;
    this.buf = Buffer.alloc(0);
    this.pending = new Map();
    this.ready = false;
    this.user = null;
    this.onClose = null;
    this._ready = null;
  }

  static pipePath(i) {
    if (process.platform === 'win32') return `\\\\?\\pipe\\discord-ipc-${i}`;
    const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || '/tmp';
    return path.join(base, `discord-ipc-${i}`);
  }

  static open(p) {
    return new Promise((resolve, reject) => {
      const s = net.createConnection(p);
      s.once('connect', () => { s.removeListener('error', reject); resolve(s); });
      s.once('error', reject);
    });
  }

  async connect() {
    for (let i = 0; i < 10 && !this.socket; i++) {
      try { this.socket = await DiscordIPC.open(DiscordIPC.pipePath(i)); } catch { /* tenta o próximo */ }
    }
    if (!this.socket) {
      throw new Error('Não encontrei o Discord. Abra o aplicativo do Discord (desktop, não o navegador) e tente de novo.');
    }

    this.socket.on('data', (d) => this._onData(d));
    this.socket.on('error', () => {});
    this.socket.on('close', () => this._closed('Conexão com o Discord foi encerrada.'));

    const ready = new Promise((resolve, reject) => {
      this._ready = { resolve, reject };
      setTimeout(() => reject(new Error('O Discord não respondeu ao handshake.')), 8000);
    });
    this._send(OP.HANDSHAKE, { v: 1, client_id: this.clientId });
    await ready;
  }

  _send(op, payload) {
    const json = Buffer.from(JSON.stringify(payload), 'utf8');
    const head = Buffer.alloc(8);
    head.writeInt32LE(op, 0);
    head.writeInt32LE(json.length, 4);
    this.socket.write(Buffer.concat([head, json]));
  }

  _onData(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    while (this.buf.length >= 8) {
      const op = this.buf.readInt32LE(0);
      const len = this.buf.readInt32LE(4);
      if (this.buf.length < 8 + len) break;
      let data = {};
      try { data = JSON.parse(this.buf.slice(8, 8 + len).toString('utf8')); } catch { /* ignora */ }
      this.buf = this.buf.slice(8 + len);
      this._onFrame(op, data);
    }
  }

  _onFrame(op, data) {
    if (op === OP.PING) return this._send(OP.PONG, data);
    if (op === OP.CLOSE) {
      const msg = data && data.message ? data.message : 'Discord recusou a conexão.';
      const err = new Error(/invalid client/i.test(msg) ? 'Application ID inválido (o Discord não reconhece esse ID).' : msg);
      if (this._ready) { this._ready.reject(err); this._ready = null; }
      return this._closed(err.message);
    }
    if (op !== OP.FRAME) return;

    if (data.evt === 'READY') {
      this.ready = true;
      this.user = data.data && data.data.user ? data.data.user : null;
      if (this._ready) { this._ready.resolve(); this._ready = null; }
      return;
    }
    const p = data.nonce && this.pending.get(data.nonce);
    if (p) {
      this.pending.delete(data.nonce);
      if (data.evt === 'ERROR') p.reject(new Error((data.data && data.data.message) || 'Erro do Discord'));
      else p.resolve(data.data);
    } else if (data.evt === 'ERROR' && this._ready) {
      this._ready.reject(new Error((data.data && data.data.message) || 'Erro do Discord'));
      this._ready = null;
    }
  }

  _closed(reason) {
    this.ready = false;
    for (const p of this.pending.values()) p.reject(new Error(reason));
    this.pending.clear();
    if (this.onClose) { const cb = this.onClose; this.onClose = null; cb(reason); }
  }

  setActivity(activity) {
    return new Promise((resolve, reject) => {
      if (!this.ready) return reject(new Error('Não conectado ao Discord.'));
      const nonce = crypto.randomUUID();
      this.pending.set(nonce, { resolve, reject });
      setTimeout(() => {
        if (this.pending.delete(nonce)) reject(new Error('O Discord demorou demais para responder.'));
      }, 6000);
      this._send(OP.FRAME, {
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid, activity: activity || null },
        nonce,
      });
    });
  }

  close() {
    this.onClose = null;
    this.ready = false;
    try { this.socket && this.socket.destroy(); } catch { /* nada */ }
  }
}

/* ------------------------------------------------------------------ */
/* Estado + montagem da activity                                       */
/* ------------------------------------------------------------------ */
let ipc = null;
const state = { connected: false, active: false, user: null, appName: null, message: '', activity: null };

const clip = (s, n = 128) => String(s ?? '').trim().slice(0, n);
const isHttp = (u) => /^https?:\/\/\S+$/i.test(u);

function buildActivity(f) {
  const a = {};
  const type = Number(f.type);
  if ([0, 2, 3, 5].includes(type)) a.type = type;

  const details = clip(f.details);
  const st = clip(f.state);
  if (details.length >= 2) a.details = details;
  if (st.length >= 2) a.state = st;

  const now = Math.floor(Date.now() / 1000);
  const secs = Math.max(0, Math.floor(Number(f.timerSeconds) || 0));
  if (f.timerMode === 'elapsed') a.timestamps = { start: now - secs };
  else if (f.timerMode === 'remaining' && secs > 0) a.timestamps = { end: now + secs };

  const assets = {};
  if (clip(f.largeImage, 256)) assets.large_image = clip(f.largeImage, 256);
  if (clip(f.largeText) && assets.large_image) assets.large_text = clip(f.largeText);
  if (clip(f.smallImage, 256)) assets.small_image = clip(f.smallImage, 256);
  if (clip(f.smallText) && assets.small_image) assets.small_text = clip(f.smallText);
  if (Object.keys(assets).length) a.assets = assets;

  const cur = Math.floor(Number(f.partyCurrent));
  const max = Math.floor(Number(f.partyMax));
  if (cur >= 1 && max >= 1 && cur <= max) a.party = { id: 'party-' + crypto.randomBytes(6).toString('hex'), size: [cur, max] };

  const buttons = [];
  for (const [l, u] of [[f.button1Label, f.button1Url], [f.button2Label, f.button2Url]]) {
    const label = clip(l, 32), url = clip(u, 512);
    if (label && isHttp(url)) buttons.push({ label, url });
  }
  if (buttons.length) a.buttons = buttons;

  return a;
}

async function fetchAppName(clientId) {
  try {
    const r = await fetch(`https://discord.com/api/v10/applications/${clientId}/rpc`, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    const j = await r.json();
    return j && j.name ? String(j.name) : null;
  } catch { return null; }
}

async function ensureConnected(clientId) {
  if (ipc && ipc.ready && ipc.clientId === clientId) return;
  if (ipc) { ipc.close(); ipc = null; }
  const c = new DiscordIPC(clientId);
  await c.connect();
  c.onClose = (reason) => {
    if (ipc === c) { ipc = null; state.connected = false; state.active = false; state.message = reason; }
  };
  ipc = c;
  state.connected = true;
  state.user = c.user ? { username: c.user.username, global_name: c.user.global_name || null } : null;
  state.appName = await fetchAppName(clientId);
}

async function start(form) {
  const clientId = clip(form.clientId, 32);
  if (!/^\d{15,22}$/.test(clientId)) throw new Error('Application ID inválido: deve ser só números (17 a 20 dígitos).');
  await ensureConnected(clientId);
  const activity = buildActivity(form);
  if (!activity.details && !activity.state && !activity.assets && !activity.timestamps) {
    throw new Error('Preencha pelo menos um campo (linha 1, linha 2, imagem ou tempo).');
  }
  await ipc.setActivity(activity);
  state.active = true;
  state.activity = activity;
  state.message = 'Status ativo no seu perfil.';
}

async function stop() {
  if (ipc) {
    try { if (ipc.ready) await ipc.setActivity(null); } catch { /* ignora */ }
    ipc.close();
    ipc = null;
  }
  state.connected = false; state.active = false; state.activity = null; state.message = 'Status removido.';
}

/* ------------------------------------------------------------------ */
/* Busca na lista pública de jogos do Discord                          */
/* ------------------------------------------------------------------ */
let gamesCache = { at: 0, list: [] };
async function searchGames(q) {
  if (!gamesCache.list.length || Date.now() - gamesCache.at > 6 * 3600 * 1000) {
    const r = await fetch('https://discord.com/api/v10/applications/detectable', { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('Não consegui baixar a lista de jogos do Discord.');
    const raw = await r.json();
    gamesCache = { at: Date.now(), list: raw.map((g) => ({ id: g.id, name: g.name, icon: g.icon_hash || g.icon || null, lower: String(g.name).toLowerCase() })) };
  }
  const n = q.trim().toLowerCase();
  if (n.length < 2) return [];
  const starts = [], has = [];
  for (const g of gamesCache.list) {
    if (g.lower.startsWith(n)) starts.push(g); else if (g.lower.includes(n)) has.push(g);
    if (starts.length >= 20) break;
  }
  return [...starts, ...has].slice(0, 20).map(({ id, name, icon }) => ({ id, name, icon }));
}

/* ------------------------------------------------------------------ */
/* Presets                                                             */
/* ------------------------------------------------------------------ */
function readPresets() {
  try { return JSON.parse(fs.readFileSync(PRESETS_FILE, 'utf8')); } catch { return {}; }
}
function writePresets(p) { fs.writeFileSync(PRESETS_FILE, JSON.stringify(p, null, 2), 'utf8'); }

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */
const allowedHosts = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 100_000) { reject(new Error('Corpo grande demais')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('JSON inválido')); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  // Proteção contra DNS rebinding / páginas de terceiros chamando a API local
  if (!allowedHosts.has(req.headers.host || '')) return sendJson(res, 403, { error: 'host não permitido' });
  if (req.method !== 'GET') {
    const origin = req.headers.origin;
    if (origin && !allowedHosts.has(origin.replace(/^https?:\/\//, ''))) return sendJson(res, 403, { error: 'origem não permitida' });
  }

  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(INDEX_FILE));
    }
    if (req.method === 'GET' && url.pathname === '/api/state') return sendJson(res, 200, state);
    if (req.method === 'POST' && url.pathname === '/api/start') {
      try { await start(await readBody(req)); return sendJson(res, 200, state); }
      catch (e) { state.message = e.message; return sendJson(res, 400, { error: e.message, state }); }
    }
    if (req.method === 'GET' && url.pathname === '/api/games') {
      try { return sendJson(res, 200, await searchGames(url.searchParams.get('q') || '')); }
      catch (e) { return sendJson(res, 502, { error: e.message }); }
    }
    if (req.method === 'POST' && url.pathname === '/api/stop') { await stop(); return sendJson(res, 200, state); }

    if (url.pathname === '/api/presets') {
      if (req.method === 'GET') return sendJson(res, 200, readPresets());
      if (req.method === 'POST') {
        const { name, data } = await readBody(req);
        const n = clip(name, 60);
        if (!n || typeof data !== 'object' || !data) return sendJson(res, 400, { error: 'Nome ou dados inválidos' });
        const all = readPresets(); all[n] = data; writePresets(all);
        return sendJson(res, 200, all);
      }
      if (req.method === 'DELETE') {
        const all = readPresets(); delete all[url.searchParams.get('name')]; writePresets(all);
        return sendJson(res, 200, all);
      }
    }
    sendJson(res, 404, { error: 'não encontrado' });
  } catch (e) {
    sendJson(res, 500, { error: e.message });
  }
});

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}`;
  console.log(`\n  Discord Status Customizado rodando em ${url}\n  (feche esta janela para encerrar e remover o status)\n`);
  if (!process.env.NO_OPEN) {
    if (process.platform === 'win32') exec(`start "" "${url}"`);
    else if (process.platform === 'darwin') exec(`open "${url}"`);
    else exec(`xdg-open "${url}"`);
  }
});
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `A porta ${PORT} já está em uso (o app já está aberto?).` : e.message);
  process.exit(1);
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await stop(); process.exit(0); });
