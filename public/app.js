(() => {
  const $ = id => document.getElementById(id);
  // запит із тайм-аутом і повторами при обриві зв'язку
  const api = async (u, data, tries = 1, ms = 8000) => {
    for (let i = 1; ; i++) {
      const c = new AbortController(), timer = setTimeout(() => c.abort(), ms);
      try { return await (await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data || {}), signal: c.signal })).json(); }
      catch { if (i >= tries) return { error: 'net' }; await new Promise(r => setTimeout(r, 800 * i)); }
      finally { clearTimeout(timer); }
    }
  };
  let marks = [], starting = false, replaying = false;
  const replayLabel = n => $('replay').textContent = n > 0 ? `⟲ ще раз (${n})` : '⟲ ще раз';
  const audio = $('audio'); let sid, round, answered, raf, fb, t0 = null, sfx;

  // ---- тема + два логотипи ----
  const setTheme = t => {
    document.documentElement.dataset.theme = t;
    const src = t === 'dark' ? 'img/logo-white.png' : 'img/logo-black.png';
    ['logoBig', 'logoMini', 'logoEnd'].forEach(i => $(i).src = src);
    try { localStorage.setItem('fh-theme', t); } catch {}
  };
  let saved; try { saved = localStorage.getItem('fh-theme'); } catch {}
  setTheme(saved || 'dark');
  $('theme').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

  const show = id => document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.id === id));
  const best = () => { try { return +localStorage.getItem('fh-best') || 0; } catch { return 0; } };
  const refreshBest = () => $('best').textContent = best() ? 'Рекорд: ' + best() : '';
  refreshBest();

  const beep = (f, d, type = 'square') => { try { sfx = sfx || new (window.AudioContext || window.webkitAudioContext)(); const o = sfx.createOscillator(), g = sfx.createGain(); o.type = type; o.frequency.value = f; g.gain.value = .08; g.gain.exponentialRampToValueAtTime(.0001, sfx.currentTime + d); o.connect(g).connect(sfx.destination); o.start(); o.stop(sfx.currentTime + d); } catch {} };
  const WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
  const unlock = () => { try { audio.src = WAV; audio.play().catch(() => {}); sfx = sfx || new (window.AudioContext || window.webkitAudioContext)(); sfx.resume(); } catch {} };

  // ---- еквалайзер: спектр рахуємо з декодованого файлу за позицією плеєра (працює і на iPhone, звук не перехоплюється) ----
  const NB = 32, N = 1024, EDGES = Array.from({ length: NB + 1 }, (_, k) => Math.round(2 * Math.pow(150, k / NB))); // з 2-го біна: без різкого саббасу
  for (let k = 1; k < EDGES.length; k++) if (EDGES[k] <= EDGES[k - 1]) EDGES[k] = EDGES[k - 1] + 1;
  const bars = new Array(NB).fill(0), mags = new Float32Array(N / 2), re = new Float32Array(N), im = new Float32Array(N);
  const WIN = Float32Array.from({ length: N }, (_, i) => .42 - .5 * Math.cos(2 * Math.PI * i / N) + .08 * Math.cos(4 * Math.PI * i / N));
  let eqRaf = null, fgCol = '#fff', colT = 99, pcm = null, rate = 44100, pcmJob = 0;
  async function loadSpectrum(src) {
    const job = ++pcmJob; pcm = null; mags.fill(0);
    try {
      const data = await (await fetch(src)).arrayBuffer();
      const buf = await new Promise((res, rej) => sfx.decodeAudioData(data, res, rej));
      if (job === pcmJob) { pcm = buf.getChannelData(0); rate = buf.sampleRate; }
    } catch {} // не вдалося: лишається ритмічна імітація
  }
  function fft() {
    for (let i = 1, j = 0; i < N; i++) {
      let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
      if (i < j) { const a = re[i]; re[i] = re[j]; re[j] = a; const b = im[i]; im[i] = im[j]; im[j] = b; }
    }
    for (let len = 2; len <= N; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < N; i += len) for (let k = 0, cr = 1, ci = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
  function targets() {
    const out = new Array(NB).fill(0);
    if (pcm) {
      const at = Math.floor(audio.currentTime * rate) - N / 2;
      for (let i = 0; i < N; i++) { re[i] = (pcm[at + i] || 0) * WIN[i]; im[i] = 0; }
      fft();
      for (let i = 0; i < N / 2; i++) mags[i] = .75 * mags[i] + .25 * Math.hypot(re[i], im[i]) / N;
      const byte = i => Math.max(0, Math.min(255, (20 * Math.log10(mags[i] || 1e-12) + 100) * 255 / 70));
      for (let k = 0; k < NB; k++) { let s = 0, n = 0; for (let i = EDGES[k]; i < EDGES[k + 1] && i < N / 2; i++) { s += byte(i); n++; } out[k] = Math.pow((n ? s / n : 0) / 255, 1.25) * (1 + k * .012); }
      for (let p = 0; p < 2; p++) { const c = out.slice(); for (let k = 0; k < NB; k++) out[k] = (c[Math.max(0, k - 1)] + 2 * c[k] + c[Math.min(NB - 1, k + 1)]) / 4; } // вирівнюємо сусідні стовпчики
      return out;
    }
    if (!audio.paused) { const t = audio.currentTime, beat = Math.pow(Math.abs(Math.sin(Math.PI * t * 1.9)), 4);
      for (let k = 0; k < NB; k++) out[k] = (.2 + .6 * (Math.sin(t * (1.7 + k * .23) + k * 1.3) * .5 + .5)) * (.35 + .65 * beat * (1 - k / (NB * 1.3))); }
    return out;
  }
  function drawEq() {
    const cv = $('eq'), w = cv.clientWidth, h = cv.clientHeight, dpr = window.devicePixelRatio || 1;
    if (!w || !h) { eqRaf = null; return; }
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    if (++colT > 30) { fgCol = getComputedStyle(document.documentElement).getPropertyValue('--fg').trim(); colT = 0; }
    const playing = isClip() && !audio.paused && !audio.ended, tg = playing ? targets() : new Array(NB).fill(0);
    for (let k = 0; k < NB; k++) bars[k] += (tg[k] - bars[k]) * (tg[k] > bars[k] ? .35 : .1);
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const gap = 4, bw = (w - gap * (NB - 1)) / NB; ctx.fillStyle = fgCol;
    for (let k = 0; k < NB; k++) { const v = Math.min(1, bars[k]), bh = Math.max(2, v * h * .92); ctx.globalAlpha = .3 + .7 * v; ctx.fillRect(k * (bw + gap), h - bh, bw, bh); }
    ctx.globalAlpha = 1;
    eqRaf = (playing || bars.some(b => b > .01)) ? requestAnimationFrame(drawEq) : null;
  }
  const eqOn = on => { if (on && !eqRaf) eqRaf = requestAnimationFrame(drawEq); };
  window.addEventListener('resize', () => { if (!eqRaf) drawEq(); });
  const isClip = () => round && audio.src.indexOf('data:') !== 0;
  const started = () => { if (!isClip()) return; eqOn(true); $('replay').classList.remove('need'); startClock(); };

  // ---- зворотний відлік стартує, коли реально пішов звук ----
  function startClock() { if (!round || t0 !== null || answered) return; clearTimeout(fb); t0 = performance.now(); tick(); }
  function tick() {
    if (t0 === null || answered) return;
    const left = Math.max(0, round.limit - (performance.now() - t0) / 1000);
    $('bar').style.transform = `scaleX(${left / round.limit})`;
    $('secs').textContent = Math.ceil(left);
    document.querySelector('.clock').classList.toggle('low', left < 5);
    document.querySelector('.timer').classList.toggle('low', left < 5);
    if (left <= 0) return answer(null);
    raf = requestAnimationFrame(tick);
  }

  async function start() {
    if (starting) return; // подвійний тап не створює дві гри
    starting = true; unlock(); $('err').hidden = true;
    $('play').disabled = $('again').disabled = true; $('play').textContent = 'Завантаження…';
    const r = await api('/api/start', {}, 1, 70000); // безкоштовний сервер прокидається до хвилини
    starting = false; $('play').disabled = $('again').disabled = false; $('play').textContent = 'Грати';
    if (r.error) return fail(r.msg || (r.error === 'net' ? 'Немає зʼєднання із сервером.' : 'Не вдалося почати гру.'));
    sid = r.sid; marks = []; $('hScore').textContent = '0'; loadRound(r);
  }
  function fail(msg) {
    cancelAnimationFrame(raf); clearTimeout(fb); audio.pause(); round = null;
    $('dim').hidden = true; $('streak').hidden = true; $('err').textContent = msg; $('err').hidden = false; show('s-start');
  }
  function loadRound(r) {
    cancelAnimationFrame(raf); clearTimeout(fb);
    round = r; answered = false; t0 = null; replaying = false; replayLabel(r.replays);
    show('s-game');
    $('hRound').textContent = r.n + '/' + r.total;
    $('dim').hidden = true; $('reveal').hidden = true; $('streak').hidden = true; $('s-game').classList.remove('revealed'); $('replay').classList.remove('need');
    $('bar').style.transform = 'scaleX(1)'; $('secs').textContent = r.limit;
    document.querySelector('.clock').classList.remove('low'); document.querySelector('.timer').classList.remove('low');
    $('opts').innerHTML = '';
    r.options.forEach((o, i) => { const b = document.createElement('button'); b.className = 'opt'; b.textContent = o; b.onclick = () => answer(o, b); $('opts').appendChild(b); });
    audio.src = r.audio; audio.currentTime = 0; eqOn(true); loadSpectrum(r.audio);
    audio.play().catch(() => $('replay').classList.add('need'));
    fb = setTimeout(startClock, 6000); // якщо звук не стартував — відлік все одно піде
  }
  async function answer(choice, btn) {
    if (answered) return; answered = true; cancelAnimationFrame(raf); clearTimeout(fb);
    document.querySelectorAll('.opt').forEach(b => b.disabled = true);
    const r = await api('/api/answer', { sid, token: round.token, choice }, 3);
    if (r.error) return fail(r.msg || 'Гру перервано (сервер перезапустився). Почни заново.');
    document.querySelectorAll('.opt').forEach(b => { if (b.textContent === r.answer) b.classList.add('right'); else if (b === btn) b.classList.add('wrong'); else b.classList.add('faded'); });
    $('hScore').textContent = r.score; marks.push(r.ok);
    $('verdict').textContent = r.ok ? 'Є!' : (choice === null ? 'Час вийшов' : 'Мимо');
    $('verdict').classList.toggle('bad', !r.ok);
    $('rtitle').textContent = r.answer;
    $('gain').textContent = r.ok ? '+' + r.gain + (r.streak > 1 ? ' · серія ×' + r.streak : '') : '';
    $('cover').src = r.cover || ''; $('reveal').classList.toggle('nocover', !r.cover);
    if (r.streak > 1) { $('streak').textContent = 'КОМБО ×' + r.streak; $('streak').hidden = false; }
    if (r.ok) beep(660, .15); else { beep(110, .35, 'sawtooth'); document.body.classList.add('hit'); setTimeout(() => document.body.classList.remove('hit'), 400); }
    $('next').textContent = r.last ? 'Результат' : 'Далі';
    $('next').disabled = false;
    $('next').onclick = () => { $('next').disabled = true; unlock(); r.last ? finish(r) : nextRound(); };
    $('dim').hidden = false; $('reveal').hidden = false; $('s-game').classList.add('revealed'); $('next').focus({ preventScroll: true });
  }
  async function nextRound() { const r = await api('/api/next', { sid }, 3); if (r.error) return fail(r.msg || 'Гру перервано. Почни заново.'); if (r.finished) { round = null; $('dim').hidden = true; show('s-start'); } else loadRound(r); }
  function finish(r) {
    audio.pause(); $('dim').hidden = true; $('streak').hidden = true; round = null;
    const pct = r.correct / r.total;
    $('endRank').dataset.t = $('endRank').textContent = pct === 1 ? 'Ти свій' : pct >= .7 ? 'Фанат' : pct >= .4 ? 'Слухач' : 'Новачок';
    $('endScore').textContent = r.score;
    $('endText').textContent = `Вгадано ${r.correct} з ${r.total}. Найдовша серія: ${r.best}.`;
    if (r.score > best()) { try { localStorage.setItem('fh-best', r.score); } catch {} }
    refreshBest(); show('s-end'); window.scrollTo(0, 0);
    Story.prepare({ rank: $('endRank').textContent, score: r.score, correct: r.correct, total: r.total, best: r.best, marks: [...marks] });
  }
  $('play').onclick = start; $('again').onclick = start;
  $('replay').onclick = async () => {
    if (!isClip()) return;
    audio.currentTime = 0;
    audio.play().then(() => { eqOn(true); $('replay').classList.remove('need'); }).catch(() => {});
    if (answered || replaying) return;
    replaying = true; const token = round.token;
    const r = await api('/api/replay', { sid, token });
    if (!round || round.token !== token) return;
    replaying = false;
    if (r.error || answered) return;
    replayLabel(r.left);
    if (r.reset) { clearTimeout(fb); cancelAnimationFrame(raf); t0 = performance.now(); tick(); } // відлік заново, лише коли сервер дозволив
  };
  window.addEventListener('beforeunload', e => { if (round) { e.preventDefault(); e.returnValue = ''; } }); // випадкове оновлення сторінки
  audio.onplaying = started;
    audio.onerror = () => { if (isClip()) $('replay').classList.add('need'); };
  document.addEventListener('keydown', e => {
    if (!$('s-game').classList.contains('on') || answered || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^[1-4]$/.test(e.key)) { const b = $('opts').children[+e.key - 1]; if (b) b.click(); }
  });
})();
