// Картка 1080×1920 для Instagram Stories + «Поділитися»
(() => {
  const $ = id => document.getElementById(id);
  const W = 1080, H = 1920, BG = '#000', FG = '#ece8df', DIM = '#8d8a83', RED = '#d4141c';
  const HEAD = "Oswald, Impact, 'Arial Narrow', sans-serif", MONO = "'IBM Plex Mono', 'Courier New', monospace";
  let file = null, url = '', job = 0;

  const load = src => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  const fonts = text => Promise.race([
    Promise.all([document.fonts.load('700 100px Oswald', text), document.fonts.load('500 40px "IBM Plex Mono"', text)]).catch(() => {}),
    new Promise(r => setTimeout(r, 2500))
  ]);

  async function render(d) {
    const cta = 'А ти вгадаєш більше?', stat = `Вгадано ${d.correct} з ${d.total}. Серія: ${d.best}`;
    const [logo] = await Promise.all([load('img/logo-white.png'), fonts(d.rank.toUpperCase() + cta.toUpperCase() + stat + d.score + 'БАЛІВ F.HATE')]);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d');
    x.fillStyle = BG; x.fillRect(0, 0, W, H);
    // червона смуга та зерно
    x.fillStyle = RED; x.beginPath(); x.moveTo(0, 760); x.lineTo(W, 520); x.lineTo(W, 600); x.lineTo(0, 880); x.fill();
    for (let i = 0; i < 9000; i++) { x.fillStyle = `rgba(236,232,223,${Math.random() * .14})`; x.fillRect(Math.random() * W, Math.random() * H, 3, 3); }
    // верх і низ лишаємо вільними під інтерфейс Instagram
    if (logo) { const h = 600, w = h * logo.width / logo.height; x.drawImage(logo, (W - w) / 2, 190, w, h); }
    const text = (t, y, size, color, font = HEAD, weight = 700, shadow = false) => {
      x.textAlign = 'center'; x.textBaseline = 'alphabetic';
      do x.font = `${weight} ${size}px ${font}`; while (x.measureText(t).width > W - 140 && (size -= 2) > 20);
      if (shadow) { x.fillStyle = RED; x.fillText(t, W / 2 + 7, y + 5); }
      x.fillStyle = color; x.fillText(t, W / 2, y);
    };
    text(d.rank.toUpperCase(), 990, 170, FG, HEAD, 700, true);
    text(String(d.score), 1285, 290, FG);
    text('БАЛІВ', 1355, 48, DIM);
    // квадрати: де вгадав, а де ні (без назв, щоб не спойлерити)
    const n = d.marks.length, s = Math.min(64, (W - 160) / n - 14), x0 = (W - n * (s + 14) + 14) / 2;
    d.marks.forEach((ok, i) => { x.fillStyle = ok ? FG : RED; x.fillRect(x0 + i * (s + 14), 1405, s, s); });
    text(stat, 1540, 48, DIM, MONO, 500);
    text(cta.toUpperCase(), 1630, 68, FG);
    if (!/^(localhost|127\.|192\.168\.|10\.|\[)/.test(location.host)) text(location.host, 1695, 36, RED, MONO, 500);
    return cv;
  }

  window.Story = {
    async prepare(d) {
      const me = ++job, btn = $('share');
      file = null; btn.disabled = true; btn.textContent = 'Готую сторіс…';
      try {
        const cv = await render(d);
        const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .92));
        if (me !== job) return;
        url = cv.toDataURL('image/jpeg', .92);
        file = new File([blob], 'fhate-story.jpg', { type: 'image/jpeg' });
        btn.textContent = 'Поділитися в сторіс'; btn.disabled = false;
      } catch (e) { console.error(e); if (me === job) btn.textContent = 'Не вдалося створити картку'; }
    }
  };

  const preview = () => { $('storyImg').src = url; $('save').href = url; $('story').hidden = false; $('close').focus(); };
  // share() викликається одразу в обробнику тапу — інакше iPhone його заблокує
  $('share').onclick = () => {
    if (!file) return;
    if (navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file] }).catch(e => { if (e.name !== 'AbortError') preview(); });
    else preview();
  };
  $('close').onclick = () => $('story').hidden = true;
})();
