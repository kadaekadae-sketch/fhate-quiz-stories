// F.HATE quiz — сервер без залежностей (Node.js 16+). Усі відповіді та рахунок живуть ТІЛЬКИ тут.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const ROUNDS = 10, OPTIONS = 4, TIME_LIMIT = 20, GRACE = 15, MAX_REPLAYS = 5; // секунди / кількість
const SESSION_TTL = 2 * 3600e3, MAX_SESSIONS = 1000;
const DIR = { songs: path.join(__dirname, 'songs'), covers: path.join(__dirname, 'covers'), pub: path.join(__dirname, 'public') };
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4' };
const AUDIO = ['.mp3', '.ogg', '.wav', '.m4a'], IMG = ['.jpg', '.jpeg', '.png', '.webp'];
const HEX = /^[0-9a-f]{24}$/;
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; media-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'";

// ---------- пісні (кеш 5 с) ----------
const key = n => n.normalize('NFC').trim().toLowerCase();
let songCache = { t: 0, list: [] };
function loadSongs() {
  if (Date.now() - songCache.t < 5000) return songCache.list;
  const ls = d => fs.existsSync(d) ? fs.readdirSync(d) : [];
  const covers = {};
  ls(DIR.covers).forEach(f => { const e = path.extname(f).toLowerCase(); if (IMG.includes(e)) covers[key(path.basename(f, path.extname(f)))] = f; });
  const seen = new Set();
  const usable = f => { try { const st = fs.statSync(path.join(DIR.songs, f)); return st.isFile() && st.size > 0; } catch { return false; } };
  const list = ls(DIR.songs).filter(f => !f.startsWith('.') && AUDIO.includes(path.extname(f).toLowerCase()) && usable(f)).map(f => {
    const title = path.basename(f, path.extname(f)).normalize('NFC').trim();
    return { title, file: path.join(DIR.songs, f), cover: covers[key(title)] ? path.join(DIR.covers, covers[key(title)]) : null };
  }).filter(s => s.title && !seen.has(key(s.title)) && seen.add(key(s.title)));
  songCache = { t: Date.now(), list }; return list;
}

// ---------- утиліти ----------
const rnd = () => crypto.randomBytes(12).toString('hex');
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const sessions = new Map(), files = new Map(), buckets = new Map();
const ipOf = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '?').split(',')[0].trim().slice(0, 64);
function hit(key, max, win) { // обмеження частоти запитів
  const now = Date.now(); let b = buckets.get(key);
  if (!b || now - b.t > win) { b = { n: 0, t: now, win }; buckets.set(key, b); }
  return ++b.n <= max;
}
const SEC_HEADERS = { 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Cross-Origin-Opener-Policy': 'same-origin' };
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const bad = (res, code = 400, error = 'bad request', msg) => json(res, code, { error, msg });
const body = req => new Promise(resolve => { // максимум 2 КБ, інакше null
  let b = '', big = false;
  req.on('data', c => { if (big) return; b += c; if (b.length > 2048) { big = true; resolve(null); } });
  req.on('end', () => { if (big) return; try { const o = JSON.parse(b || '{}'); resolve(o && typeof o === 'object' && !Array.isArray(o) ? o : {}); } catch { resolve({}); } });
  req.on('error', () => resolve(null));
});
const link = f => { const t = rnd(); files.set(t, { file: f, until: Date.now() + 3600e3 }); return t; };
const validIds = (o, ...keys) => o && keys.every(k => typeof o[k] === 'string' && HEX.test(o[k]));

setInterval(() => { // прибирання пам'яті
  const now = Date.now();
  for (const [k, s] of sessions) if (now - s.last > SESSION_TTL) sessions.delete(k);
  for (const [k, f] of files) if (f.until < now) files.delete(k);
  for (const [k, b] of buckets) if (now - b.t > b.win) buckets.delete(k);
}, 60e3).unref();
process.on('uncaughtException', e => console.error('uncaught', e));
process.on('unhandledRejection', e => console.error('unhandled', e));

function nextRound(s) {
  if (s.i >= s.queue.length) return null;
  const song = s.queue[s.i];
  const options = shuffle([song, ...shuffle(s.songs.filter(x => x !== song)).slice(0, OPTIONS - 1)]).map(x => x.title);
  const now = Date.now();
  s.round = { song, token: rnd(), issued: now, t0: now, replays: 0, done: false };
  return (s.round.payload = { n: s.i + 1, total: s.queue.length, audio: '/api/f/' + link(song.file), options, token: s.round.token, limit: TIME_LIMIT, replays: MAX_REPLAYS });
}

function sendFile(req, res, file) {
  let st; try { st = fs.statSync(file); } catch { res.writeHead(404); return res.end(); }
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let a = 0, b = st.size - 1, code = 200;
  if (m && (m[1] || m[2])) {
    if (m[1]) { a = +m[1]; if (m[2]) b = Math.min(+m[2], st.size - 1); } else { a = Math.max(0, st.size - +m[2]); }
    if (a > b || a >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    code = 206;
  }
  const h = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1, 'Cache-Control': 'no-store' };
  if (code === 206) h['Content-Range'] = `bytes ${a}-${b}/${st.size}`;
  res.writeHead(code, h);
  const stream = fs.createReadStream(file, { start: a, end: b });
  stream.on('error', () => res.destroy()); res.on('close', () => stream.destroy());
  stream.pipe(res);
}

const server = http.createServer(async (req, res) => {
  for (const k in SEC_HEADERS) res.setHeader(k, SEC_HEADERS[k]);
  const ip = ipOf(req);
  try {
    if (!hit('G', 6000, 60e3)) return bad(res, 429, 'rate', 'Сервер зараз зайнятий. Спробуй за хвилину.');
    let url; try { url = new URL(req.url, 'http://x'); } catch { return bad(res); }
    const p = url.pathname;

    if (p === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }

    if (p.startsWith('/api/f/')) { // непрозорі посилання: ім'я файлу не видно
      if (req.method !== 'GET' && req.method !== 'HEAD') return bad(res, 405);
      if (!hit(ip + '|f', 1200, 60e3)) return bad(res, 429, 'rate', 'Забагато запитів. Зачекай хвилину.');
      const f = files.get(p.slice(7));
      if (!f || f.until < Date.now()) { res.writeHead(404); return res.end(); }
      return sendFile(req, res, f.file);
    }

    if (p.startsWith('/api/')) {
      if (req.method !== 'POST') return bad(res, 405);
      if (!hit(ip + '|api', 240, 60e3)) return bad(res, 429, 'rate', 'Забагато запитів. Зачекай хвилину.');
      const data = await body(req); if (data === null) return bad(res, 413);

      if (p === '/api/start') {
        if (!hit(ip + '|start', 20, 600e3)) return bad(res, 429, 'rate', 'Забагато нових ігор. Зачекай кілька хвилин.');
        const songs = loadSongs();
        if (songs.length < 2) return bad(res, 400, 'no songs', 'Поклади щонайменше 2 пісні в папку songs/');
        if (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
        const sid = rnd(), s = { songs, queue: shuffle([...songs]).slice(0, ROUNDS), i: 0, score: 0, streak: 0, best: 0, correct: 0, last: Date.now() };
        sessions.set(sid, s);
        return json(res, 200, { sid, ...nextRound(s) });
      }

      if (!validIds(data, 'sid')) return bad(res);
      const s = sessions.get(data.sid); if (!s) return bad(res, 400, 'no session');
      s.last = Date.now();

      if (p === '/api/answer') {
        if (!validIds(data, 'token')) return bad(res);
        const choice = data.choice;
        if (!(choice === null || (typeof choice === 'string' && choice.length <= 300))) return bad(res);
        const r = s.round;
        if (!r || r.token !== data.token) return bad(res, 400, 'bad round');
        if (r.done) return json(res, 200, r.result); // повтор після обриву зв'язку: бали вдруге не нараховуються
        r.done = true;
        const total = (Date.now() - r.issued) / 1000, since = (Date.now() - r.t0) / 1000;
        const ok = choice === r.song.title && since <= TIME_LIMIT + GRACE;
        let gain = 0;
        if (ok) { s.streak++; s.best = Math.max(s.best, s.streak); s.correct++; gain = 100 + Math.round(Math.max(0, TIME_LIMIT - Math.max(total, 1.2)) * 5) + Math.min(s.streak - 1, 5) * 20; s.score += gain; } else s.streak = 0;
        s.i++;
        const last = s.i >= s.queue.length;
        return json(res, 200, r.result = { ok, gain, score: s.score, streak: s.streak, answer: r.song.title, cover: r.song.cover ? '/api/f/' + link(r.song.cover) : null, last, ...(last ? { correct: s.correct, total: s.queue.length, best: s.best } : {}) });
      }

      if (p === '/api/replay') {
        if (!validIds(data, 'token')) return bad(res);
        const r = s.round;
        if (!r || r.token !== data.token || r.done) return bad(res, 400, 'bad round');
        const reset = r.replays < MAX_REPLAYS;
        if (reset) { r.replays++; r.t0 = Date.now(); }
        return json(res, 200, { reset, left: MAX_REPLAYS - r.replays });
      }

      if (p === '/api/next') { // нову пісню можна лише після відповіді на попередню (інакше за наборами варіантів вичислили б відповідь)
        if (s.round && !s.round.done) return json(res, 200, { ...s.round.payload, replays: MAX_REPLAYS - s.round.replays }); // той самий раунд
        const r = nextRound(s); return json(res, 200, r || { finished: true });
      }
      return bad(res, 404);
    }

    // ---- статика ----
    if (req.method !== 'GET' && req.method !== 'HEAD') return bad(res, 405);
    if (!hit(ip + '|f', 1200, 60e3)) return bad(res, 429, 'rate');
    let rel; try { rel = decodeURIComponent(p); } catch { return bad(res); }
    if (rel.includes('\0') || rel.split(/[\/\\]/).some(seg => seg.startsWith('.'))) { res.writeHead(404); return res.end('404'); }
    const f = path.join(DIR.pub, path.normalize(rel === '/' ? 'index.html' : rel));
    if (!f.startsWith(DIR.pub + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('404'); }
    return sendFile(req, res, f);
  } catch (e) { console.error(e); if (!res.headersSent) { res.writeHead(500); } res.end(); }
});
server.requestTimeout = 20e3; server.headersTimeout = 10e3; server.keepAliveTimeout = 5e3;
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Порт ${PORT} зайнятий: гра вже запущена? Закрий її або вкажи інший PORT.` : e); process.exit(1); });
server.listen(PORT, () => console.log(`F.HATE quiz: http://localhost:${PORT}  (пісень знайдено: ${loadSongs().length})`));
