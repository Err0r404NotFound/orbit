// Gráficos canvas propios (sin dependencias, compatibles con la CSP de MV3).
// DonutChart: anillo interactivo con hover y click. LineChart: líneas + barras con doble eje.

export const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || name;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const fmt = (n) => new Intl.NumberFormat('es-ES').format(Math.round(n));

function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.parentElement.getBoundingClientRect();
  const w = Math.max(10, rect.width);
  const h = Math.max(10, rect.height);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function showTip(tip, html, x, y, parent) {
  tip.innerHTML = html;
  tip.classList.add('show');
  const pr = parent.getBoundingClientRect();
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  let left = x + 14, top = y - th - 10;
  if (left + tw > pr.width) left = x - tw - 14;
  if (top < 0) top = y + 14;
  tip.style.transform = `translate(${left}px, ${top}px)`;
}
const hideTip = (tip) => tip.classList.remove('show');

export class DonutChart {
  constructor(canvas, tip, { onSelect } = {}) {
    this.canvas = canvas;
    this.tip = tip;
    this.onSelect = onSelect;
    this.segs = [];
    this.hover = -1;
    this.progress = 0;
    new ResizeObserver(() => this.draw()).observe(canvas.parentElement);
    let raf = 0;
    canvas.addEventListener('mousemove', (e) => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; this._move(e); }); });
    canvas.addEventListener('mouseleave', () => { this.hover = -1; hideTip(this.tip); this.draw(); });
    canvas.addEventListener('click', () => {
      if (this.hover >= 0 && this.onSelect) this.onSelect(this.segs[this.hover].key);
    });
  }

  setData(segs) {
    this.segs = segs.filter((s) => s.value > 0);
    this.total = this.segs.reduce((a, s) => a + s.value, 0);
    const start = performance.now();
    const tick = (now) => {
      this.progress = easeOut(Math.min(1, (now - start) / 450));
      this.draw();
      if (this.progress < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  _geom() {
    const { w, h } = this._size || { w: 0, h: 0 };
    const R = Math.min(w, h) / 2 - 10;
    return { cx: w / 2, cy: h / 2, R, r: R * 0.8 };
  }

  _move(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const { cx, cy, R, r } = this._geom();
    const dx = x - cx, dy = y - cy;
    const dist = Math.hypot(dx, dy);
    let idx = -1;
    if (dist >= r - 4 && dist <= R + 10 && this.total) {
      let ang = Math.atan2(dy, dx) + Math.PI / 2;
      if (ang < 0) ang += Math.PI * 2;
      let acc = 0;
      for (let i = 0; i < this.segs.length; i++) {
        const sweep = (this.segs[i].value / this.total) * Math.PI * 2;
        if (ang >= acc && ang < acc + sweep) { idx = i; break; }
        acc += sweep;
      }
    }
    if (idx !== this.hover) { this.hover = idx; this.draw(); }
    this.canvas.style.cursor = idx >= 0 ? 'pointer' : 'default';
    if (idx >= 0) {
      const s = this.segs[idx];
      const pct = ((s.value / this.total) * 100).toFixed(1);
      showTip(this.tip, `<span class="tip-dot" style="background:${cssVar(s.color)}"></span><b>${s.label}</b><br>${fmt(s.value)} cuentas · ${pct}%`, x, y, this.canvas.parentElement);
    } else hideTip(this.tip);
  }

  draw() {
    const { ctx, w, h } = setupCanvas(this.canvas);
    this._size = { w, h };
    ctx.clearRect(0, 0, w, h);
    const { cx, cy, R, r } = this._geom();
    ctx.beginPath();
    ctx.arc(cx, cy, (R + r) / 2, 0, Math.PI * 2);
    ctx.strokeStyle = cssVar('--track');
    ctx.lineWidth = R - r;
    ctx.stroke();
    if (!this.total) return;
    const gap = this.segs.length > 1 ? 0.012 : 0;
    let a = -Math.PI / 2;
    const totalSweep = Math.PI * 2 * this.progress;
    this.segs.forEach((s, i) => {
      const sweep = (s.value / this.total) * totalSweep;
      const out = i === this.hover ? R + 4 : R;
      const a0 = a + gap / 2, a1 = a + Math.max(sweep - gap / 2, gap / 2 + 0.001);
      ctx.beginPath();
      ctx.arc(cx, cy, out, a0, a1);
      ctx.arc(cx, cy, r, a1, a0, true);
      ctx.closePath();
      const col = cssVar(s.color);
      ctx.fillStyle = col;
      ctx.globalAlpha = this.hover >= 0 && i !== this.hover ? 0.35 : 1;
      ctx.fill();
      ctx.globalAlpha = 1;
      a += sweep;
    });
  }
}

function niceStep(range, ticks) {
  const raw = range / ticks;
  const mag = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const norm = raw / mag;
  const nice = norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10;
  return nice * mag;
}

function niceScale(min, max, ticks = 4) {
  if (min === max) { min -= 1; max += 1; }
  const step = niceStep(max - min, ticks);
  return { min: Math.floor(min / step) * step, max: Math.ceil(max / step) * step, step };
}

export class LineChart {
  constructor(canvas, tip) {
    this.canvas = canvas;
    this.tip = tip;
    this.data = null;
    this.hover = -1;
    this.progress = 0;
    new ResizeObserver(() => this.draw()).observe(canvas.parentElement);
    let raf = 0;
    canvas.addEventListener('mousemove', (e) => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; this._move(e); }); });
    canvas.addEventListener('mouseleave', () => { this.hover = -1; hideTip(this.tip); this.draw(); });
  }

  setData(data) {
    this.data = data;
    const start = performance.now();
    const tick = (now) => {
      this.progress = easeOut(Math.min(1, (now - start) / 450));
      this.draw();
      if (this.progress < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  _x(i) {
    const n = this.data.labels.length;
    const { l, r } = this.pad;
    const W = this._size.w - l - r;
    return n === 1 ? l + W / 2 : l + (i * W) / (n - 1);
  }

  _move(e) {
    if (!this.data || !this.data.labels.length) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    let best = -1, bd = Infinity;
    this.data.labels.forEach((_, i) => {
      const d = Math.abs(this._x(i) - x);
      if (d < bd) { bd = d; best = i; }
    });
    if (best !== this.hover) { this.hover = best; this.draw(); }
    const d = this.data;
    const rows = [...d.lines, ...d.bars].map((s) =>
      `<div class="tip-row"><span class="tip-dot" style="background:${cssVar(s.color)}"></span>${s.label}<b>${fmt(s.values[best])}</b></div>`).join('');
    showTip(this.tip, `<div class="tip-title">${d.labels[best]}</div>${rows}`, x, y, this.canvas.parentElement);
  }

  draw() {
    const { ctx, w, h } = setupCanvas(this.canvas);
    this._size = { w, h };
    this.pad = { l: 56, r: 44, t: 18, b: 34 };
    ctx.clearRect(0, 0, w, h);
    const d = this.data;
    if (!d || !d.labels.length) return;
    const { l, r, t, b } = this.pad;
    const H = h - t - b;
    const n = d.labels.length;
    const lineVals = d.lines.flatMap((s) => s.values);
    const ls = niceScale(Math.min(...lineVals) * 0.97, Math.max(...lineVals) * 1.02);
    const bmax = Math.max(1, ...d.bars.flatMap((s) => s.values));
    const bs = niceScale(0, bmax);
    const yL = (v) => t + H - ((v - ls.min) / (ls.max - ls.min)) * H * this.progress - (1 - this.progress) * 0;
    const yB = (v) => t + H - (v / bs.max) * H * this.progress;

    ctx.font = '11px Consolas, "Cascadia Mono", monospace';
    ctx.lineWidth = 1;
    const grid = cssVar('--grid'), muted = cssVar('--muted');
    for (let v = ls.min; v <= ls.max + 1e-9; v += ls.step) {
      const yy = t + H - ((v - ls.min) / (ls.max - ls.min)) * H;
      ctx.strokeStyle = grid;
      ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(l, yy); ctx.lineTo(w - r, yy); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = muted;
      ctx.textAlign = 'right';
      ctx.fillText(fmt(v), l - 10, yy + 4);
    }
    ctx.textAlign = 'left';
    for (let v = 0; v <= bs.max + 1e-9; v += bs.step) {
      const yy = t + H - (v / bs.max) * H;
      ctx.fillStyle = muted;
      ctx.fillText(fmt(v), w - r + 8, yy + 4);
    }
    ctx.textAlign = 'center';
    const every = Math.max(1, Math.ceil(n / 7));
    d.labels.forEach((lab, i) => {
      if (i % every === 0 || i === n - 1) {
        ctx.fillStyle = i === this.hover ? cssVar('--text') : muted;
        ctx.fillText(lab, this._x(i), h - 10);
      }
    });

    const step = n > 1 ? (w - l - r) / (n - 1) : (w - l - r);
    const bw = Math.max(3, Math.min(14, step / (d.bars.length * 2.4)));
    d.bars.forEach((s, si) => {
      ctx.fillStyle = cssVar(s.color);
      s.values.forEach((v, i) => {
        if (!v) return;
        const x = this._x(i) + (si - (d.bars.length - 1) / 2) * (bw + 3) - bw / 2;
        const y = yB(v);
        ctx.globalAlpha = this.hover === -1 || this.hover === i ? 0.85 : 0.35;
        const hh = t + H - y;
        const rr = Math.min(1, bw / 2, hh);
        ctx.beginPath();
        ctx.moveTo(x, t + H);
        ctx.lineTo(x, y + rr);
        ctx.quadraticCurveTo(x, y, x + rr, y);
        ctx.lineTo(x + bw - rr, y);
        ctx.quadraticCurveTo(x + bw, y, x + bw, y + rr);
        ctx.lineTo(x + bw, t + H);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
    });

    if (this.hover >= 0) {
      const hx = this._x(this.hover);
      ctx.strokeStyle = cssVar('--border-strong');
      ctx.beginPath(); ctx.moveTo(hx, t); ctx.lineTo(hx, t + H); ctx.stroke();
    }

    d.lines.forEach((s, si) => {
      const col = cssVar(s.color);
      const pts = s.values.map((v, i) => [this._x(i), yL(v)]);
      const path = new Path2D();
      pts.forEach(([x, y], i) => {
        if (i === 0) path.moveTo(x, y);
        else {
          const [px, py] = pts[i - 1];
          const mx = (px + x) / 2;
          path.bezierCurveTo(mx, py, mx, y, x, y);
        }
      });
      if (si === 0 && pts.length > 1) {
        const area = new Path2D(path);
        area.lineTo(pts[pts.length - 1][0], t + H);
        area.lineTo(pts[0][0], t + H);
        area.closePath();
        const g = ctx.createLinearGradient(0, t, 0, t + H);
        g.addColorStop(0, col + '26');
        g.addColorStop(1, col + '00');
        ctx.fillStyle = g;
        ctx.fill(area);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = si === 0 ? 2 : 1.5;
      if (si > 0) ctx.setLineDash([5, 4]);
      ctx.stroke(path);
      ctx.setLineDash([]);
      pts.forEach(([x, y], i) => {
        const hov = i === this.hover;
        ctx.beginPath();
        if (!hov && pts.length > 12) return;
        ctx.arc(x, y, hov ? 4 : 2.5, 0, Math.PI * 2);
        ctx.fillStyle = hov ? col : cssVar('--bg');
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = col;
        ctx.stroke();
      });
    });
  }
}
