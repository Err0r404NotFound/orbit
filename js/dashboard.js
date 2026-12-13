// Orbit · Dashboard principal

import { icon, hydrateIcons } from './icons.js';
import { DonutChart, LineChart } from './charts.js';
import * as api from './ig-api.js';
import * as store from './store.js';
import { analyze, snapshotMeta } from './analysis.js';
import { Scanner } from './scanner.js';

// ---------- Utilidades ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const nf = new Intl.NumberFormat('es-ES');
const fmt = (n) => nf.format(Math.round(n ?? 0));
const fmtDate = (ts) => new Date(ts).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
const fmtShort = (ts) => new Date(ts).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDur = (ms) => {
  if (!isFinite(ms) || ms <= 0) return '—';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
};
const BATCH = 80;

const TABS = [
  { key: 'notback', label: 'No me siguen', icon: 'user-x', tone: '--bad', empty: '¡Todas las cuentas que sigues te siguen de vuelta!' },
  { key: 'lost', label: 'Dejaron de seguirme', icon: 'user-minus', tone: '--pink', empty: 'Nadie dejó de seguirte desde el escaneo de comparación.' },
  { key: 'mutual', label: 'Mutuos', icon: 'heart', tone: '--good', empty: 'No hay seguidores mutuos en este snapshot.' },
  { key: 'fans', label: 'Fans', icon: 'sparkles', tone: '--info', empty: 'Sigues a todos los que te siguen.' },
  { key: 'new', label: 'Nuevos', icon: 'user-plus', tone: '--good', empty: 'Sin seguidores nuevos desde el escaneo de comparación.' },
  { key: 'ghosts', label: 'Fantasmas / Sin foto', icon: 'ghost', tone: '--warn', empty: 'No se detectaron cuentas sospechosas.' },
  { key: 'verified', label: 'Verificados', icon: 'badge-check', tone: '--info', empty: 'No hay cuentas verificadas en tus listas.' },
  { key: 'whitelist', label: 'Lista blanca', icon: 'shield', tone: '--warn', empty: 'Marca cuentas con la estrella para excluirlas de «No me siguen».' }
];

const App = {
  session: null,
  index: [],
  cur: null,
  prev: null,
  whitelist: {},
  settings: { theme: 'dark' },
  A: null,
  tab: 'notback',
  query: '',
  sort: 'recent',
  filter: 'all',
  list: [],
  rendered: 0,
  logs: [],
  diag: { req: 0, err: 0, totalMs: 0, last: null },
  imgCache: new Map(),
  imgQueue: [],
  imgActive: 0,
  scanner: null
};

// ---------- Toasts ----------
function toast(text, ic = 'check', tone = '--accent') {
  const el = document.createElement('div');
  el.className = 'toast';
  el.style.setProperty('--tone', `var(${tone})`);
  el.innerHTML = `${icon(ic, 16)}<span>${esc(text)}</span>`;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, 3200);
}

// ---------- Logs / diagnóstico ----------
function addLog({ level = 'info', text, status = '', ms = null }) {
  const entry = { t: Date.now(), level, text, status, ms };
  App.logs.push(entry);
  if (App.logs.length > 600) App.logs.shift();
  if (level === 'error') $('#logsDot').classList.remove('hidden');
  if ($('#drawer').classList.contains('open')) renderLogs();
}

function renderLogs() {
  const only = $('#onlyErrors').checked;
  const rows = App.logs.filter((l) => !only || l.level === 'error' || l.level === 'warn').slice(-300).reverse();
  $('#logs').innerHTML = rows.length ? rows.map((l) => `
    <div class="log ${l.level}">
      <time>${new Date(l.t).toLocaleTimeString('es-ES')}</time>
      <span class="st">${esc(l.status || l.level.toUpperCase().slice(0, 4))}</span>
      <span class="txt">${esc(l.text)}</span>
      <span class="ms">${l.ms != null ? l.ms + ' ms' : ''}</span>
    </div>`).join('') : '<p class="muted" style="padding:20px;text-align:center">Sin eventos todavía.</p>';
  const d = App.diag;
  $('#dReq').textContent = fmt(d.req);
  $('#dErr').textContent = fmt(d.err);
  $('#dAvg').textContent = d.req ? `${Math.round(d.totalMs / d.req)} ms` : '— ms';
  $('#dLast').textContent = d.last ?? '—';
}

function openDrawer(open) {
  $('#drawer').classList.toggle('open', open);
  $('#scrim').classList.toggle('show', open);
  $('#drawer').setAttribute('aria-hidden', String(!open));
  if (open) { $('#logsDot').classList.add('hidden'); renderLogs(); }
}

// Fetch con registro de diagnóstico
async function loggedFetch(path, label = '') {
  const res = await api.igGet(path);
  const d = App.diag;
  d.req++;
  d.totalMs += res.ms || 0;
  d.last = res.status || 'ERR';
  const c = api.classifyResponse(res);
  if (!c.ok) d.err++;
  const cleanPath = path.replace(/max_id=[^&]+/, 'max_id=…');
  addLog({
    level: c.ok ? 'success' : (c.kind === 'notfound' ? 'warn' : 'error'),
    status: String(res.status || 'ERR'),
    text: `${label ? label + ' — ' : ''}GET ${cleanPath}${c.ok ? '' : ' · ' + c.title}${c.ok ? '' : ` · detalle: ${String((res.data && (res.data.message || res.data.status)) || res.error || res.snippet || (res.redirected ? 'redirigido' : 'sin cuerpo')).slice(0, 160)}`}`,
    ms: res.ms ?? null
  });
  return res;
}

// ---------- Tema ----------
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#themeBtn').innerHTML = icon(theme === 'dark' ? 'sun' : 'moon', 17);
  if (App.A) renderCharts(true);
}

// ---------- Sesión ----------
async function checkSession() {
  const s = await api.getSession();
  App.session = s;
  const el = $('#conn');
  el.classList.remove('ok', 'bad');
  if (s && s.loggedIn) {
    el.classList.add('ok');
    const known = App.index.slice().reverse().find((m) => m.userId === s.userId);
    $('.conn-text', el).textContent = known ? `Conectado como @${known.username}` : `Sesión activa · ID ${s.userId}`;
    el.title = 'Sesión de Instagram detectada en este navegador';
  } else {
    el.classList.add('bad');
    $('.conn-text', el).textContent = 'Sin sesión de Instagram · clic para abrir';
    el.title = 'Inicia sesión en instagram.com y vuelve aquí';
  }
  return s;
}

// ---------- Snapshots ----------
function relevantIndex() {
  const uid = App.session && App.session.userId;
  const own = uid ? App.index.filter((m) => m.userId === uid) : [];
  return own.length ? own : App.index;
}

function fillSelects() {
  const idx = relevantIndex();
  const snapSel = $('#snapSelect');
  const cmpSel = $('#compareSelect');
  if (!idx.length) {
    snapSel.innerHTML = '<option value="">Sin snapshots</option>';
    cmpSel.innerHTML = '<option value="">Sin comparación</option>';
    snapSel.disabled = cmpSel.disabled = true;
    return;
  }
  snapSel.disabled = cmpSel.disabled = false;
  snapSel.innerHTML = idx.slice().reverse().map((m, i) =>
    `<option value="${m.id}">${i === 0 ? '● ' : ''}${fmtDate(m.ts)} · ${fmt(m.followers)} seg.</option>`).join('');
  snapSel.value = App.cur ? App.cur.id : idx[idx.length - 1].id;
  fillCompare();
}

function fillCompare() {
  const idx = relevantIndex();
  const cmpSel = $('#compareSelect');
  const curId = $('#snapSelect').value;
  const curMeta = idx.find((m) => m.id === curId);
  const older = idx.filter((m) => curMeta && m.ts < curMeta.ts).reverse();
  cmpSel.innerHTML = '<option value="">Sin comparación</option>' + older.map((m) =>
    `<option value="${m.id}">vs ${fmtDate(m.ts)}</option>`).join('');
  cmpSel.value = App.prev && older.some((m) => m.id === App.prev.id) ? App.prev.id : (older[0] ? older[0].id : '');
}

async function loadSnapshots(curId, prevId) {
  App.index = await store.listSnapshots();
  const idx = relevantIndex();
  if (!idx.length) { App.cur = App.prev = null; App.A = null; fillSelects(); renderAll(); return; }
  const curMeta = idx.find((m) => m.id === curId) || idx[idx.length - 1];
  App.cur = await store.getSnapshot(curMeta.id);
  let prevMeta = null;
  if (prevId === undefined) {
    const older = idx.filter((m) => m.ts < curMeta.ts);
    prevMeta = older[older.length - 1] || null;
  } else if (prevId) {
    prevMeta = idx.find((m) => m.id === prevId) || null;
  }
  App.prev = prevMeta ? await store.getSnapshot(prevMeta.id) : null;
  fillSelects();
  recompute();
  renderAll();
}

function recompute() {
  App.A = App.cur ? analyze(App.cur, App.prev, App.whitelist) : null;
}

// ---------- Render general ----------
function renderAll() {
  renderHeader();
  renderKpis();
  renderCharts();
  renderTabs();
  renderList();
  updateStorageUsage();
}

function renderHeader() {
  const idx = relevantIndex();
  const last = idx[idx.length - 1];
  $('#lastScan').innerHTML = last
    ? `Último escaneo: <b>${fmtDate(last.ts)}</b> · @${esc(last.username)} · ${idx.length} snapshot${idx.length > 1 ? 's' : ''} guardado${idx.length > 1 ? 's' : ''}${App.prev ? ` · comparando con ${fmtDate(App.prev.ts)}` : ''}`
    : 'Aún no hay escaneos guardados. Inicia sesión en Instagram y pulsa «Iniciar escaneo».';
  $('#deleteSnapBtn').disabled = !App.cur;
  renderBudget();
}

// ---------- Frecuencia de escaneo recomendada ----------
// Instagram no publica sus límites. Estos valores son conservadores a propósito:
// cuentas normales hasta 2 escaneos/24 h separados 6 h; cuentas grandes, 1 al día.
const SCAN_POLICY = { maxPerDay: 2, minGapH: 6, bigAccount: 5000, bigMaxPerDay: 1, bigGapH: 24 };

function scanBudget() {
  const idx = relevantIndex();
  const now = Date.now();
  const day = idx.filter((m) => now - m.ts < 864e5);
  const last = idx[idx.length - 1];
  const sinceH = last ? (now - last.ts) / 36e5 : Infinity;
  const big = Boolean(last && last.followers + last.following > SCAN_POLICY.bigAccount);
  const max = big ? SCAN_POLICY.bigMaxPerDay : SCAN_POLICY.maxPerDay;
  const gap = big ? SCAN_POLICY.bigGapH : SCAN_POLICY.minGapH;
  let waitH = Math.max(0, gap - sinceH);
  if (day.length >= max) waitH = Math.max(waitH, (day[0].ts + 864e5 - now) / 36e5);
  return { used: day.length, max, gap, big, waitH, ok: waitH <= 0 };
}

const fmtHours = (h) => {
  const m = Math.max(1, Math.ceil(h * 60));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
};

function renderBudget() {
  const el = $('#budget');
  if (!el) return;
  const b = scanBudget();
  el.className = 'budget ' + (b.ok ? 'ok' : 'wait');
  el.innerHTML = `Escaneos en las últimas 24 h: <b>${b.used}/${b.max}</b> recomendados${b.big ? ' (cuenta grande)' : ''} · ` +
    (b.ok ? 'puedes escanear ahora' : `próximo escaneo recomendado en <b>${fmtHours(b.waitH)}</b>`);
}

function deltaChip(v, invert = false) {
  if (v === null || v === undefined) return '<span class="delta flat">—</span>';
  if (v === 0) return '<span class="delta flat">±0</span>';
  const up = v > 0;
  const good = invert ? !up : up;
  return `<span class="delta ${good ? 'up' : 'down'}">${up ? '+' : ''}${fmt(v)}</span>`;
}

function animateNumber(el, to, { decimals = 0, suffix = '' } = {}) {
  const from = Number(el.dataset.v || 0);
  el.dataset.v = to;
  const start = performance.now();
  const dur = 500;
  const step = (now) => {
    const p = Math.min(1, (now - start) / dur);
    const e = 1 - Math.pow(1 - p, 3);
    const v = from + (to - from) * e;
    el.textContent = (decimals ? v.toFixed(decimals).replace('.', ',') : fmt(v)) + suffix;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function renderKpis() {
  const s = App.A ? App.A.stats : null;
  const z = (k) => (s ? s[k] : 0);
  const cards = [
    { key: 'followers', label: 'Seguidores', icon: 'users', tone: '--accent', value: z('followers'), chip: deltaChip(s && s.deltaFollowers), sub: s && s.hasPrev ? 'vs snapshot comparado' : 'Total actual' },
    { key: 'following', label: 'Seguidos', icon: 'user-check', tone: '--info', value: z('following'), chip: deltaChip(s && s.deltaFollowing, true), sub: 'Cuentas que sigues' },
    { key: 'mutual', label: 'Mutuos', icon: 'heart', tone: '--good', value: z('mutual'), tab: 'mutual', chip: `<span class="delta up">${s ? s.reciprocity.toFixed(1).replace('.', ',') : 0}%</span>`, sub: 'Reciprocidad sobre seguidos', bar: s ? s.reciprocity : 0 },
    { key: 'notback', label: 'No me siguen', icon: 'user-x', tone: '--bad', value: z('notback'), tab: 'notback', chip: `<span class="delta down">${s ? s.notbackPct.toFixed(1).replace('.', ',') : 0}%</span>`, sub: s && s.notbackWl ? `${fmt(s.notbackWl)} excluidas por lista blanca` : 'De las cuentas que sigues', bar: s ? s.notbackPct : 0 },
    { key: 'ratio', label: 'Ratio seguidores/seguidos', icon: 'activity', tone: '--warn', value: s ? s.ratio : 0, decimals: 2, suffix: '×', chip: '', sub: s ? (s.ratio >= 1 ? 'Te siguen más de los que sigues' : 'Sigues más de los que te siguen') : '—' },
    { key: 'lost', label: 'Unfollows', icon: 'user-minus', tone: '--pink', value: z('lost'), tab: 'lost', chip: s && s.hasPrev ? `<span class="delta up">+${fmt(s.gained)} nuevos</span>` : '', sub: s && s.hasPrev ? 'Desde el snapshot comparado' : 'Requiere 2 escaneos' }
  ];
  const wrap = $('#kpis');
  if (!wrap.children.length) {
    wrap.innerHTML = cards.map((c) => `
      <div class="kpi glass" data-key="${c.key}" ${c.tab ? `data-tab="${c.tab}"` : ''} style="--tone:var(${c.tone})">
        <div class="kpi-top"><div class="kpi-icon">${icon(c.icon, 17)}</div><div class="kpi-chip"></div></div>
        <div class="kpi-label">${c.label}</div>
        <div class="kpi-value" data-v="0">0</div>
        <div class="kpi-sub"></div>
        ${c.bar !== undefined ? '<div class="mini-bar"><div></div></div>' : ''}
      </div>`).join('');
    $$('.kpi[data-tab]', wrap).forEach((el) => el.addEventListener('click', () => {
      setTab(el.dataset.tab);
      $('.explorer').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
  }
  cards.forEach((c) => {
    const el = $(`.kpi[data-key="${c.key}"]`, wrap);
    animateNumber($('.kpi-value', el), c.value, { decimals: c.decimals || 0, suffix: c.suffix || '' });
    $('.kpi-chip', el).innerHTML = c.chip;
    $('.kpi-sub', el).textContent = c.sub;
    const bar = $('.mini-bar div', el);
    if (bar) requestAnimationFrame(() => { bar.style.width = Math.min(100, c.bar) + '%'; });
  });
}

// ---------- Gráficos ----------
let donut, line;
function renderCharts(redrawOnly = false) {
  if (!donut) {
    donut = new DonutChart($('#donut'), $('#donutTip'), { onSelect: (k) => setTab(k) });
    line = new LineChart($('#line'), $('#lineTip'));
  }
  if (redrawOnly) { donut.draw(); line.draw(); return; }
  const s = App.A ? App.A.stats : null;
  const segs = [
    { key: 'mutual', label: 'Mutuos', value: s ? s.mutual : 0, color: '--good' },
    { key: 'notback', label: 'No me siguen', value: s ? s.notback : 0, color: '--bad' },
    { key: 'fans', label: 'Fans (no los sigo)', value: s ? s.fans : 0, color: '--info' },
    { key: 'whitelist', label: 'Lista blanca', value: s ? s.notbackWl : 0, color: '--warn' }
  ];
  donut.setData(segs);
  const total = segs.reduce((a, b) => a + b.value, 0);
  animateNumber($('#donutValue'), s ? s.reciprocity : 0, { decimals: 1, suffix: '%' });
  $('#donutLegend').innerHTML = segs.map((g) => `
    <button class="legend-item" data-tab="${g.key}">
      <span class="sw" style="background:var(${g.color})"></span>
      <span class="lbl">${g.label}</span>
      <b>${fmt(g.value)}</b>
      <small>${total ? ((g.value / total) * 100).toFixed(1).replace('.', ',') : 0}%</small>
    </button>`).join('');
  $$('#donutLegend .legend-item').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));

  const idx = relevantIndex();
  const lineData = {
    labels: idx.map((m) => fmtShort(m.ts)),
    lines: [
      { label: 'Seguidores', color: '--accent', values: idx.map((m) => m.followers) },
      { label: 'Seguidos', color: '--accent-2', values: idx.map((m) => m.following) }
    ],
    bars: [
      { label: 'Nuevos', color: '--good', values: idx.map((m) => m.gained || 0) },
      { label: 'Unfollows', color: '--bad', values: idx.map((m) => m.lost || 0) }
    ]
  };
  line.setData(lineData);
  $('#lineEmpty').classList.toggle('hidden', idx.length >= 2);
  $('#lineLegend').innerHTML = [...lineData.lines, ...lineData.bars]
    .map((s2) => `<span class="lg"><i style="background:var(${s2.color})"></i>${s2.label}</span>`).join('');
}

// ---------- Tabs y lista ----------
function renderTabs() {
  const L = App.A ? App.A.lists : {};
  $('#tabs').innerHTML = TABS.map((t) => `
    <button class="tab ${t.key === App.tab ? 'active' : ''}" role="tab" data-tab="${t.key}" style="--tone:var(${t.tone})">
      ${icon(t.icon, 15)}<span>${t.label}</span><span class="count">${fmt((L[t.key] || []).length)}</span>
    </button>`).join('');
}

function setTab(key) {
  if (!TABS.some((t) => t.key === key)) return;
  App.tab = key;
  $$('#tabs .tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === key));
  renderList();
}

function filteredList() {
  if (!App.A) return [];
  let arr = (App.A.lists[App.tab] || []).slice();
  const q = App.query.trim().toLowerCase().replace(/^@/, '');
  if (q) arr = arr.filter((u) => u.username.toLowerCase().includes(q) || (u.full_name || '').toLowerCase().includes(q));
  const f = App.filter;
  if (f === 'private') arr = arr.filter((u) => u.is_private);
  else if (f === 'public') arr = arr.filter((u) => !u.is_private);
  else if (f === 'verified') arr = arr.filter((u) => u.is_verified);
  else if (f === 'nopic') arr = arr.filter((u) => u.anon_pic);
  const byName = (a, b) => a.username.localeCompare(b.username, 'es');
  const sorters = {
    recent: (a, b) => a.order - b.order,
    oldest: (a, b) => b.order - a.order,
    alpha: byName,
    'alpha-desc': (a, b) => byName(b, a),
    private: (a, b) => (b.is_private - a.is_private) || a.order - b.order,
    public: (a, b) => (a.is_private - b.is_private) || a.order - b.order
  };
  arr.sort(sorters[App.sort] || sorters.recent);
  return arr;
}

const AVATAR_COLORS = ['#8a6f4d', '#6b7f5a', '#7d5a6b', '#5a6f80', '#a0674a', '#6e6a5c', '#4f6b66', '#8c7a3e'];
function initials(u) {
  const src = (u.full_name || u.username || '?').trim();
  const parts = src.split(/[\s._]+/).filter(Boolean);
  return ((parts[0] || '?')[0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
}
function colorFor(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

function badgesFor(u) {
  const b = [];
  const add = (cls, txt, ic) => b.push(`<span class="b ${cls}">${ic ? icon(ic, 11) : ''}${txt}</span>`);
  if (App.tab === 'lost') {
    if (u.lostStatus === 'unfollow') add('pink', 'Unfollow reciente', 'user-minus');
    else if (u.lostStatus === 'gone') add('bad', 'Bloqueo o cuenta desactivada', 'alert');
    else add('neutral', 'Sin verificar');
    if (u.renamedTo) add('info', `Ahora @${esc(u.renamedTo)}`);
    if (u.youFollow) add('warn', 'Aún la sigues');
  } else {
    if (u.followsYou) add('good', 'Te sigue', 'check');
    else add('bad', 'No te sigue');
    if (u.youFollow && App.tab !== 'notback' && App.tab !== 'mutual') add('accent', 'La sigues');
    if (u.isNew) add('good', 'Nuevo', 'sparkles');
  }
  if (u.is_verified) add('info', 'Verificada', 'badge-check');
  if (u.is_private) add('neutral', 'Privada', 'lock');
  if (u.anon_pic) add('warn', 'Sin foto', 'ghost');
  if (App.tab === 'ghosts') u.ghost.reasons.filter((r) => r !== 'Sin foto').forEach((r) => add('warn', esc(r)));
  if (u.whitelisted) add('warn', 'Lista blanca', 'shield');
  return b.join('');
}

function cardHTML(u) {
  const pic = App.imgCache.get(u.pic) || u.pic;
  const fallbackOnly = !u.pic || u.anon_pic;
  return `
    <article class="ucard" data-id="${esc(u.id)}">
      <div class="avatar ${fallbackOnly ? 'noimg plain' : ''}">
        ${fallbackOnly ? '' : `<img src="${esc(pic)}" data-src="${esc(u.pic)}" loading="lazy" referrerpolicy="no-referrer" alt="">`}
        <span class="fallback" style="background:${colorFor(u.id)}">${esc(initials(u))}</span>
        ${u.is_verified ? `<span class="vmark">${icon('badge-check', 15)}</span>` : ''}
      </div>
      <div class="uinfo">
        <div class="uname" title="${esc(u.full_name || u.username)}">${esc(u.full_name || u.username)}</div>
        <div class="handle">@${esc(u.username)}</div>
        <div class="badges">${badgesFor(u)}</div>
      </div>
      <div class="uactions">
        <button class="icon-btn sm wl-btn ${u.whitelisted ? 'on' : ''}" data-act="wl" title="${u.whitelisted ? 'Quitar de la lista blanca' : 'Añadir a la lista blanca'}">${icon('star', 15)}</button>
        <a class="icon-btn sm" href="https://www.instagram.com/${encodeURIComponent(u.renamedTo || u.username)}/" target="_blank" rel="noopener noreferrer" title="Abrir perfil">${icon('external', 15)}</a>
      </div>
    </article>`;
}

function renderList() {
  App.list = filteredList();
  App.rendered = 0;
  $('#grid').innerHTML = '';
  const total = (App.A && App.A.lists[App.tab] || []).length;
  $('#listCount').textContent = App.list.length === total
    ? `${fmt(total)} cuenta${total === 1 ? '' : 's'}`
    : `${fmt(App.list.length)} de ${fmt(total)} cuentas`;
  const hints = {
    lost: App.prev ? `Comparado con ${fmtDate(App.prev.ts)}. «Bloqueo o desactivada» = la cuenta ya no es visible para ti.` : 'Necesitas un snapshot anterior para comparar.',
    new: App.prev ? `Desde ${fmtDate(App.prev.ts)}` : 'Necesitas un snapshot anterior para comparar.',
    notback: App.A && App.A.stats.notbackWl ? `${fmt(App.A.stats.notbackWl)} cuentas ocultas por la lista blanca` : '',
    ghosts: 'Heurística: foto por defecto, sufijos numéricos, nombres aleatorios o palabras spam.'
  };
  $('#listHint').textContent = hints[App.tab] || '';
  const empty = $('#empty');
  if (!App.list.length) {
    empty.classList.remove('hidden');
    const t = TABS.find((x) => x.key === App.tab);
    if (!App.cur) {
      $('#emptyTitle').textContent = 'Todavía no hay datos';
      $('#emptyMsg').innerHTML = 'Asegúrate de tener la sesión de Instagram abierta en este navegador y pulsa <b>Iniciar escaneo</b>. El primer escaneo crea tu snapshot base.';
    } else if (App.query || App.filter !== 'all') {
      $('#emptyTitle').textContent = 'Sin resultados';
      $('#emptyMsg').textContent = 'Prueba con otra búsqueda o quita los filtros.';
    } else if ((App.tab === 'lost' || App.tab === 'new') && !App.prev) {
      $('#emptyTitle').textContent = 'Necesitas otro escaneo';
      $('#emptyMsg').textContent = 'Esta vista compara dos snapshots. Haz otro escaneo más adelante o elige uno en «Comparar con».';
    } else {
      $('#emptyTitle').textContent = 'Nada por aquí';
      $('#emptyMsg').textContent = t ? t.empty : '';
    }
  } else {
    empty.classList.add('hidden');
    appendBatch();
  }
}

function appendBatch() {
  if (App.rendered >= App.list.length) return;
  const slice = App.list.slice(App.rendered, App.rendered + BATCH);
  $('#grid').insertAdjacentHTML('beforeend', slice.map(cardHTML).join(''));
  App.rendered += slice.length;
}

// ---------- Imágenes (fallback vía proxy del service worker) ----------
function queueImage(img) {
  App.imgQueue.push(img);
  pumpImages();
}
async function pumpImages() {
  while (App.imgActive < 4 && App.imgQueue.length) {
    const img = App.imgQueue.shift();
    if (!img.isConnected) continue;
    App.imgActive++;
    const src = img.dataset.src;
    api.proxyImage(src).then((r) => {
      if (r && r.ok) {
        App.imgCache.set(src, r.dataUrl);
        if (img.isConnected) img.src = r.dataUrl;
      } else if (img.isConnected) {
        img.closest('.avatar').classList.add('noimg');
      }
    }).finally(() => { App.imgActive--; pumpImages(); });
  }
}

// ---------- Whitelist ----------
async function toggleWhitelist(id, btn) {
  const on = !App.whitelist[id];
  if (on) App.whitelist[id] = Date.now(); else delete App.whitelist[id];
  await store.setWhitelist(App.whitelist);
  const u = App.A && App.A.users.get(id);
  toast(on ? `@${u ? u.username : id} añadida a la lista blanca` : `@${u ? u.username : id} quitada de la lista blanca`, on ? 'shield' : 'x', on ? '--warn' : '--muted');
  const card = btn.closest('.ucard');
  const removes = (on && App.tab === 'notback') || (!on && App.tab === 'whitelist');
  recompute();
  renderKpis();
  renderCharts();
  renderTabs();
  if (removes && card) {
    card.classList.add('removing');
    setTimeout(() => {
      card.remove();
      App.list = filteredList();
      App.rendered = Math.max(0, App.rendered - 1);
      $('#listCount').textContent = `${fmt(App.list.length)} cuentas`;
      if (!App.list.length) renderList();
    }, 250);
  } else {
    btn.classList.toggle('on', on);
    btn.title = on ? 'Quitar de la lista blanca' : 'Añadir a la lista blanca';
    const fresh = filteredList().find((x) => x.id === id);
    if (fresh && card) $('.badges', card).innerHTML = badgesFor(fresh);
  }
}

// ---------- Exportación ----------
function download(name, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportRows() {
  return App.list.map((u) => ({
    username: u.username,
    full_name: u.full_name,
    id: u.id,
    profile_url: `https://www.instagram.com/${u.username}/`,
    follows_you: u.followsYou,
    you_follow: u.youFollow,
    is_private: u.is_private,
    is_verified: u.is_verified,
    no_profile_pic: u.anon_pic,
    is_new: u.isNew,
    whitelisted: u.whitelisted,
    ghost_reasons: u.ghost.reasons.join(' | '),
    ...(App.tab === 'lost' ? { lost_status: u.lostStatus, renamed_to: u.renamedTo || '' } : {})
  }));
}

function exportFile(kind) {
  if (!App.list.length) { toast('No hay datos que exportar en esta vista', 'info', '--warn'); return; }
  const rows = exportRows();
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const base = `orbit-${App.tab}-${stamp}`;
  if (kind === 'json') {
    download(`${base}.json`, JSON.stringify({ exported_at: new Date().toISOString(), view: App.tab, snapshot: App.cur && App.cur.ts, count: rows.length, users: rows }, null, 2), 'application/json');
  } else {
    const cols = Object.keys(rows[0]);
    const cell = (v) => {
      const s = String(v ?? '');
      return /[";\n,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = '﻿' + [cols.join(';'), ...rows.map((r) => cols.map((c) => cell(r[c])).join(';'))].join('\r\n');
    download(`${base}.csv`, csv, 'text/csv;charset=utf-8');
  }
  toast(`Exportadas ${fmt(rows.length)} cuentas a ${kind.toUpperCase()}`, 'download');
}

// ---------- Alertas ----------
function showAlert({ tone = 'error', title, message, actions = [] }) {
  const el = $('#alert');
  el.className = `alert ${tone === 'error' ? '' : tone}`;
  $('.alert-icon', el).innerHTML = icon(tone === 'info' ? 'info' : 'alert', 20);
  $('#alertTitle').textContent = title;
  $('#alertMsg').textContent = message;
  const box = $('#alertActions');
  box.innerHTML = '';
  actions.forEach((a) => {
    const b = document.createElement('button');
    b.className = `btn small ${a.primary ? 'primary' : ''}`;
    b.innerHTML = `${a.icon ? icon(a.icon, 14) : ''}<span>${esc(a.label)}</span>`;
    b.addEventListener('click', a.onClick);
    box.appendChild(b);
  });
}
const hideAlert = () => $('#alert').classList.add('hidden');

// ---------- Escaneo ----------
const PHASES = { followers: 'Descargando seguidores', following: 'Descargando seguidos', verify: 'Verificando unfollows', done: 'Guardando snapshot' };

function onScanUpdate(ev) {
  const { status, state, error } = ev;
  const scanning = status === 'running' || status === 'paused' || status === 'error';
  $('#scanBtn').hidden = scanning;
  $('#pauseBtn').hidden = !scanning;
  $('#cancelBtn').hidden = !scanning;
  $('#progressArea').hidden = !state;
  $('#pauseBtn').innerHTML = status === 'running'
    ? `${icon('pause', 17)}<span>Pausar</span>`
    : `${icon('play', 17)}<span>Reanudar</span>`;
  $('#pauseBtn').classList.toggle('primary', status !== 'running');

  if (state) {
    const me = state.me;
    const tf = Math.max(me.follower_count, state.followers.length);
    const tg = Math.max(me.following_count, state.following.length);
    const vq = state.verifyQueue.length;
    const doneUnits = state.followers.length + state.following.length + state.verifyIndex * 10;
    const totalUnits = tf + tg + vq * 10;
    let pct = totalUnits ? (doneUnits / totalUnits) * 100 : 0;
    if (state.phase === 'following') pct = Math.max(pct, (tf / totalUnits) * 100);
    if (state.phase === 'done') pct = 100;
    $('#progressBar').style.width = Math.min(100, pct).toFixed(1) + '%';
    $('#progressBar').classList.toggle('paused', status !== 'running');

    const label = $('#phaseLabel');
    label.className = 'phase ' + (status === 'running' ? '' : status === 'error' ? 'error' : 'paused');
    label.textContent = status === 'running' ? `${PHASES[state.phase]}${ev.longPause ? ' · pausa de seguridad' : ''}${ev.retrying ? ' · reintentando' : ''}`
      : status === 'error' ? 'Pausado por error' : 'En pausa';

    $('#progCount').textContent = `${fmt(state.followers.length + state.following.length)} / ${fmt(tf + tg)} usuarios`;
    $('#progReq').textContent = `${fmt(state.requests)} peticiones`;
    const avgMs = state.pageMs.length ? state.pageMs.reduce((a, b) => a + b, 0) / state.pageMs.length : 800;
    const remainingPages = Math.max(0, Math.ceil((tf - state.followers.length) / 50)) + Math.max(0, Math.ceil((tg - state.following.length) / 100)) + Math.max(0, vq - state.verifyIndex);
    const eta = remainingPages * (avgMs + 2500) + Math.floor(remainingPages / 12) * 12000;
    $('#progEta').textContent = `ETA ${fmtDur(eta)}`;
    $('#pFollowers').textContent = `${fmt(state.followers.length)}/${fmt(tf)}`;
    $('#pFollowing').textContent = `${fmt(state.following.length)}/${fmt(tg)}`;
    $('#pVerify').textContent = vq ? `${state.verifyIndex}/${vq}` : (state.prevFollowerIds ? '—' : 'N/A');
    const order = ['followers', 'following', 'verify', 'done'];
    const ci = order.indexOf(state.phase);
    $$('.pstep').forEach((el) => {
      const i = order.indexOf(el.dataset.phase);
      el.classList.toggle('active', i === ci);
      el.classList.toggle('complete', i < ci);
    });
  }

  if (status === 'error' && error) {
    const actions = [{ label: 'Reanudar', icon: 'play', primary: true, onClick: () => { hideAlert(); App.scanner.resume(); } }];
    if (['auth', 'checkpoint', 'parse'].includes(error.kind)) actions.push({ label: 'Abrir Instagram', icon: 'external', onClick: () => api.openInstagram() });
    actions.push({ label: 'Ver logs', icon: 'terminal', onClick: () => openDrawer(true) });
    showAlert({ tone: error.kind === 'ratelimit' ? 'warn' : 'error', title: error.title, message: `${error.message}${error.code ? ` (código ${error.code})` : ''}`, actions });
  } else if (status === 'running') {
    hideAlert();
  }
  if (status === 'idle' || status === 'done') {
    $('#progressArea').hidden = true;
  }
}

function tickCountdown() {
  const sc = App.scanner;
  const el = $('#progNext');
  if (sc && sc.status === 'running' && sc.nextAt > Date.now()) {
    el.textContent = `siguiente en ${((sc.nextAt - Date.now()) / 1000).toFixed(1)}s`;
  } else if (sc && sc.status === 'running') {
    el.textContent = 'solicitando…';
  } else el.textContent = '';
}

async function onScanFinish(snap) {
  const prev = snap.prevId ? await store.getSnapshot(snap.prevId) : null;
  const meta = snapshotMeta(snap, prev);
  try {
    await store.saveSnapshot(snap, meta);
  } catch (e) {
    addLog({ level: 'error', text: `No se pudo guardar el snapshot: ${e.message}` });
    showAlert({ title: 'Error al guardar el snapshot', message: String(e.message || e) });
    return;
  }
  toast(`Escaneo completado · ${fmt(snap.followers.length)} seguidores · ${fmt(snap.following.length)} seguidos`, 'check', '--good');
  App.prev = null;
  await loadSnapshots(snap.id, undefined);
  await checkSession();
}

// Obtiene el perfil propio con endpoints web (el de /users/{id}/info/ suele dar 429 en la web).
// 1) current_user → username  2) web_profile_info → contadores. Si los contadores fallan, sigue sin ellos.
async function fetchMe(userId) {
  const r1 = await loggedFetch(api.currentUserPath(), 'Perfil propio (usuario actual)');
  const c1 = api.classifyResponse(r1);
  let base = c1.ok && r1.data && r1.data.user ? r1.data.user : null;
  if (!base) {
    // Si Instagram no da el usuario, no bloqueamos: el escaneo solo necesita el ID (cookie ds_user_id).
    if (c1.kind === 'ratelimit' || c1.kind === 'checkpoint') return { res: r1, c: c1, me: null };
    const known = App.index.slice().reverse().find((m) => m.userId === userId);
    base = { pk: userId, username: known ? known.username : '' };
    addLog({ level: 'warn', text: 'No se pudo leer tu nombre de usuario; se escanea solo con tu ID.' });
  }
  const me = api.normalizeMe({ ...base, pk: base.pk || userId });
  if (!me.username) { me.username = `id_${userId}`; return { res: r1, c: { ok: true }, me }; }
  const r2 = await loggedFetch(api.webProfilePath(me.username), 'Perfil propio (contadores)');
  const c2 = api.classifyResponse(r2);
  const u = c2.ok && r2.data && r2.data.data && r2.data.data.user;
  if (u) {
    me.follower_count = Number(u.edge_followed_by && u.edge_followed_by.count) || 0;
    me.following_count = Number(u.edge_follow && u.edge_follow.count) || 0;
    me.full_name = u.full_name || me.full_name;
    me.pic = u.profile_pic_url_hd || u.profile_pic_url || me.pic;
    me.is_verified = Boolean(u.is_verified);
  } else {
    addLog({ level: 'warn', text: 'No se obtuvieron los contadores del perfil; el progreso se mostrará sin total.' });
  }
  return { res: r1, c: { ok: true }, me };
}

async function startScan(opts = {}) {
  hideAlert();
  if (opts.force !== true) {
    const b = scanBudget();
    if (!b.ok) {
      showAlert({
        tone: 'warn',
        title: 'Es pronto para otro escaneo',
        message: `Llevas ${b.used} escaneo(s) en las últimas 24 h. Para reducir el riesgo de bloqueos temporales se recomiendan como máximo ${b.max} al día${b.big ? ' en cuentas grandes' : `, separados al menos ${b.gap} h`}. Próximo recomendado en ${fmtHours(b.waitH)}. Instagram no publica sus límites: esto es una guía prudente, no una garantía.`,
        actions: [
          { label: 'Entendido', primary: true, onClick: hideAlert },
          { label: 'Escanear igualmente', icon: 'alert', onClick: () => startScan({ force: true }) }
        ]
      });
      return;
    }
  }
  const s = await checkSession();
  if (!s || !s.loggedIn) {
    showAlert({
      title: 'No hay sesión de Instagram',
      message: 'Abre instagram.com en este navegador, inicia sesión con normalidad y vuelve a pulsar «Iniciar escaneo». La extensión nunca te pedirá la contraseña.',
      actions: [{ label: 'Abrir Instagram', icon: 'external', primary: true, onClick: () => api.openInstagram() }]
    });
    return;
  }
  $('#scanBtn').disabled = true;
  $('#scanBtn').innerHTML = `${icon('refresh', 17)}<span>Conectando…</span>`;
  const { res, c, me: meData } = await fetchMe(s.userId);
  $('#scanBtn').disabled = false;
  $('#scanBtn').innerHTML = `${icon('radar', 17)}<span>Iniciar escaneo</span>`;
  if (!meData) {
    const err = c.ok ? { title: 'Perfil no disponible', message: 'Instagram no devolvió los datos de tu perfil.' } : c;
    showAlert({
      tone: c.kind === 'ratelimit' ? 'warn' : 'error',
      title: err.title,
      message: err.message,
      actions: [{ label: 'Reintentar', icon: 'refresh', primary: true, onClick: startScan }, { label: 'Ver logs', icon: 'terminal', onClick: () => openDrawer(true) }]
    });
    return;
  }
  void res;
  const me = meData;
  const own = App.index.filter((m) => m.userId === me.id);
  const prevMeta = own[own.length - 1];
  const prevSnapshot = prevMeta ? await store.getSnapshot(prevMeta.id) : null;
  const est = Math.ceil(me.follower_count / 50) + Math.ceil(me.following_count / 100);
  addLog({ level: 'info', text: `@${me.username}: ~${est} páginas estimadas` });
  if (me.follower_count + me.following_count > 20000) {
    showAlert({ tone: 'info', title: 'Cuenta grande', message: `Tienes ${fmt(me.follower_count + me.following_count)} relaciones. El escaneo será lento a propósito para evitar bloqueos; puedes pausarlo y continuarlo más tarde.` });
  }
  await App.scanner.start({ me, prevSnapshot });
}

// ---------- Almacenamiento ----------
async function updateStorageUsage() {
  const b = await store.usage();
  $('#storageUsage').textContent = b ? `· Almacenamiento local: ${(b / 1024 / 1024).toFixed(2)} MB` : '';
}

// ---------- Eventos ----------
function bindEvents() {
  $('#scanBtn').addEventListener('click', () => startScan());
  setInterval(renderBudget, 60000);
  $('#pauseBtn').addEventListener('click', () => {
    const sc = App.scanner;
    if (sc.status === 'running') sc.pause();
    else { hideAlert(); sc.resume(); }
  });
  $('#cancelBtn').addEventListener('click', async () => {
    if (confirm('¿Cancelar el escaneo? Se descartará el progreso de este escaneo (los snapshots guardados no se tocan).')) {
      await App.scanner.cancel();
      hideAlert();
    }
  });
  $('#conn').addEventListener('click', () => { if (!App.session || !App.session.loggedIn) api.openInstagram(); });
  $('#themeBtn').addEventListener('click', async () => {
    App.settings.theme = App.settings.theme === 'dark' ? 'light' : 'dark';
    applyTheme(App.settings.theme);
    await store.saveSettings(App.settings);
  });
  $('#logsBtn').addEventListener('click', () => openDrawer(true));
  $('#closeDrawer').addEventListener('click', () => openDrawer(false));
  $('#scrim').addEventListener('click', () => openDrawer(false));
  $('#onlyErrors').addEventListener('change', renderLogs);
  $('#clearLogs').addEventListener('click', () => { App.logs = []; App.diag = { req: 0, err: 0, totalMs: 0, last: null }; renderLogs(); });

  $('#snapSelect').addEventListener('change', (e) => loadSnapshots(e.target.value, undefined));
  $('#compareSelect').addEventListener('change', (e) => loadSnapshots($('#snapSelect').value, e.target.value || null));
  $('#deleteSnapBtn').addEventListener('click', async () => {
    if (!App.cur) return;
    if (!confirm(`¿Eliminar definitivamente el snapshot del ${fmtDate(App.cur.ts)}? No se puede deshacer.`)) return;
    await store.deleteSnapshot(App.cur.id);
    toast('Snapshot eliminado', 'trash', '--bad');
    App.cur = App.prev = null;
    await loadSnapshots(undefined, undefined);
  });

  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('.tab');
    if (b) setTab(b.dataset.tab);
  });
  let qTimer;
  $('#search').addEventListener('input', (e) => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { App.query = e.target.value; renderList(); }, 120);
  });
  $('#sort').addEventListener('change', (e) => { App.sort = e.target.value; renderList(); });
  $('#chips').addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    App.filter = c.dataset.filter;
    $$('#chips .chip').forEach((x) => x.classList.toggle('active', x === c));
    renderList();
  });
  $('#exportCsv').addEventListener('click', () => exportFile('csv'));
  $('#exportJson').addEventListener('click', () => exportFile('json'));

  $('#grid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act="wl"]');
    if (b) toggleWhitelist(b.closest('.ucard').dataset.id, b);
  });
  $('#grid').addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName !== 'IMG') return;
    if (!img.dataset.retried) { img.dataset.retried = '1'; queueImage(img); }
    else img.closest('.avatar').classList.add('noimg');
  }, true);

  new IntersectionObserver((entries) => {
    if (entries.some((en) => en.isIntersecting)) appendBatch();
  }, { rootMargin: '600px' }).observe($('#sentinel'));

  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); $('#search').focus(); }
    if (e.key === 'Escape') openDrawer(false);
  });
  window.addEventListener('beforeunload', (e) => {
    if (App.scanner && App.scanner.status === 'running') { App.scanner.persist(); e.preventDefault(); e.returnValue = ''; }
  });
  window.addEventListener('focus', () => checkSession());
}

// ---------- Inicio ----------
async function init() {
  hydrateIcons();
  App.settings = await store.getSettings();
  applyTheme(App.settings.theme);
  App.whitelist = await store.getWhitelist();
  App.index = await store.listSnapshots();
  bindEvents();
  await checkSession();

  App.scanner = new Scanner({
    fetcher: loggedFetch,
    onUpdate: onScanUpdate,
    onLog: (l) => addLog(l),
    onFinish: onScanFinish
  });
  setInterval(tickCountdown, 200);

  await loadSnapshots(undefined, undefined);

  const pending = await store.getScanState();
  if (pending && pending.me) {
    App.scanner.restore(pending);
    showAlert({
      tone: 'info',
      title: 'Hay un escaneo interrumpido',
      message: `Escaneo de @${pending.me.username} iniciado el ${fmtDate(pending.startedAt)} con ${fmt(pending.followers.length + pending.following.length)} usuarios ya descargados. Puedes continuar donde lo dejaste.`,
      actions: [
        { label: 'Reanudar', icon: 'play', primary: true, onClick: () => { hideAlert(); App.scanner.resume(); } },
        { label: 'Descartar', icon: 'trash', onClick: async () => { await App.scanner.cancel(); hideAlert(); } }
      ]
    });
  }
  addLog({ level: 'info', text: `Dashboard listo · ${App.index.length} snapshot(s) · lista blanca: ${Object.keys(App.whitelist).length}` });
}

init().catch((e) => {
  console.error(e);
  showAlert({ title: 'Error al iniciar el dashboard', message: String(e && e.message || e) });
});
