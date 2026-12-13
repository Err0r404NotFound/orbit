// Motor de escaneo con rate-limiting (jitter), pausa/reanudar, reintentos y persistencia.

import { followersPath, followingPath, userInfoPath, normalizeUser, classifyResponse } from './ig-api.js';
import * as store from './store.js';

const rand = (a, b) => a + Math.random() * (b - a);

export class Scanner {
  constructor({ fetcher, onUpdate, onLog, onFinish, config = {} }) {
    this.fetcher = fetcher;
    this.onUpdate = onUpdate;
    this.onLog = onLog;
    this.onFinish = onFinish;
    this.config = {
      minDelay: 1500,
      maxDelay: 3500,
      longPauseEvery: 12,
      longPauseMin: 8000,
      longPauseMax: 16000,
      maxRetries: 2,
      verifyLimit: 40,
      ...config
    };
    this.status = 'idle'; // idle | running | paused | error | done
    this.state = null;
    this.error = null;
    this.nextAt = 0;
    this._wake = null;
    this._timer = null;
    this._looping = false;
  }

  emit(extra = {}) {
    this.onUpdate && this.onUpdate({ status: this.status, state: this.state, error: this.error, nextAt: this.nextAt, ...extra });
  }

  log(level, text) { this.onLog && this.onLog({ level, text }); }

  _rebuildSets() {
    this.fSet = new Set(this.state.followers.map((u) => u.id));
    this.gSet = new Set(this.state.following.map((u) => u.id));
  }

  async start({ me, prevSnapshot }) {
    this.state = {
      version: 1,
      startedAt: Date.now(),
      me,
      phase: 'followers',
      cursor: null,
      followers: [],
      following: [],
      pages: 0,
      requests: 0,
      pageMs: [],
      prevSnapshotId: prevSnapshot ? prevSnapshot.id : null,
      prevFollowerIds: prevSnapshot ? prevSnapshot.followers.map((u) => u.id) : null,
      verifyQueue: [],
      verifyIndex: 0,
      lostStatus: {},
      renamed: {}
    };
    this._rebuildSets();
    this.error = null;
    this.status = 'running';
    await this.persist();
    this.log('info', `Escaneo iniciado para @${me.username} (${me.follower_count} seguidores / ${me.following_count} seguidos)`);
    this.emit();
    this.loop();
  }

  restore(state) {
    this.state = state;
    this._rebuildSets();
    this.status = 'paused';
    this.emit();
  }

  resume() {
    if (!this.state || this.status === 'running') return;
    this.error = null;
    this.status = 'running';
    this.log('info', 'Escaneo reanudado');
    this.emit();
    this.loop();
  }

  pause() {
    if (this.status !== 'running') return;
    this.status = 'paused';
    this._interrupt();
    this.log('warn', 'Escaneo pausado por el usuario');
    this.persist();
    this.emit();
  }

  async cancel() {
    this.status = 'idle';
    this._interrupt();
    this.state = null;
    this.error = null;
    await store.clearScanState();
    this.log('warn', 'Escaneo cancelado; progreso descartado');
    this.emit();
  }

  persist() { return this.state ? store.saveScanState(this.state) : Promise.resolve(); }

  _interrupt() {
    if (this._wake) {
      clearTimeout(this._timer);
      const w = this._wake;
      this._wake = null;
      w();
    }
  }

  sleep(ms) {
    this.nextAt = Date.now() + ms;
    return new Promise((resolve) => {
      this._wake = resolve;
      this._timer = setTimeout(() => { this._wake = null; resolve(); }, ms);
    });
  }

  async loop() {
    if (this._looping) return;
    this._looping = true;
    try {
      while (this.status === 'running') {
        if (this.state.phase === 'done') { await this.finish(); break; }
        const ok = await this.step();
        if (!ok || this.status !== 'running') break;
        if (this.state.phase === 'done') continue;
        const c = this.config;
        let delay = rand(c.minDelay, c.maxDelay);
        let longPause = false;
        if (this.state.pages > 0 && this.state.pages % c.longPauseEvery === 0) {
          delay = rand(c.longPauseMin, c.longPauseMax);
          longPause = true;
          this.log('info', `Pausa de seguridad larga: ${(delay / 1000).toFixed(1)}s`);
        }
        this.nextAt = Date.now() + delay;
        this.emit({ delay, longPause });
        await this.sleep(delay);
      }
    } catch (e) {
      this.error = { kind: 'internal', title: 'Error interno', message: String(e && e.message || e), code: -1 };
      this.status = 'error';
      await this.persist();
      this.emit();
    } finally {
      this._looping = false;
    }
  }

  async request(path, label, { allowNotFound = false } = {}) {
    let attempt = 0;
    for (;;) {
      const res = await this.fetcher(path, label);
      this.state.requests++;
      const c = classifyResponse(res);
      if (c.ok) {
        this.state.pageMs.push(res.ms || 0);
        if (this.state.pageMs.length > 30) this.state.pageMs.shift();
        return { data: res.data };
      }
      if (allowNotFound && c.kind === 'notfound') return { notFound: true };
      if (allowNotFound && (c.kind === 'ratelimit' || c.kind === 'unknown')) return { softFail: c };
      if (c.retryable && attempt < this.config.maxRetries && this.status === 'running') {
        attempt++;
        const wait = 2500 * Math.pow(2, attempt) + rand(0, 1500);
        this.log('warn', `${c.title}. Reintento ${attempt}/${this.config.maxRetries} en ${(wait / 1000).toFixed(1)}s`);
        this.emit({ retrying: true, delay: wait });
        await this.sleep(wait);
        if (this.status !== 'running') return null;
        continue;
      }
      this.error = c;
      this.status = 'error';
      this.log('error', `${c.title} — escaneo pausado automáticamente`);
      await this.persist();
      this.emit();
      return null;
    }
  }

  async step() {
    const s = this.state;
    if (s.phase === 'followers' || s.phase === 'following') {
      const isF = s.phase === 'followers';
      const path = isF ? followersPath(s.me.id, s.cursor) : followingPath(s.me.id, s.cursor);
      const list = isF ? s.followers : s.following;
      const set = isF ? this.fSet : this.gSet;
      const res = await this.request(path, `${isF ? 'Seguidores' : 'Seguidos'} · página ${s.pages + 1}`);
      if (!res) return false;
      const users = (res.data.users || []).map(normalizeUser);
      let added = 0;
      for (const u of users) {
        if (!set.has(u.id)) { set.add(u.id); list.push(u); added++; }
      }
      s.pages++;
      const next = res.data.next_max_id;
      if (next && users.length > 0) {
        s.cursor = String(next);
      } else {
        s.cursor = null;
        this.log('success', `${isF ? 'Seguidores' : 'Seguidos'} completados: ${list.length}`);
        if (isF) s.phase = 'following';
        else this._prepareVerify();
      }
      if (added === 0 && next && users.length > 0) {
        this.log('warn', 'Página sin usuarios nuevos (posible duplicado de cursor)');
      }
      await this.persist();
      return true;
    }
    if (s.phase === 'verify') {
      if (s.verifyIndex >= s.verifyQueue.length) { s.phase = 'done'; return true; }
      const id = s.verifyQueue[s.verifyIndex];
      const res = await this.request(userInfoPath(id), `Verificando unfollow ${s.verifyIndex + 1}/${s.verifyQueue.length}`, { allowNotFound: true });
      if (!res) return false;
      if (res.softFail) {
        // La verificación es opcional: si Instagram la limita, se guarda el snapshot sin ella.
        this.log('warn', `Verificación de unfollows omitida (${res.softFail.title}). Se guardan como «Sin verificar».`);
        s.phase = 'done';
        await this.persist();
        return true;
      }
      if (res.notFound || !(res.data && res.data.user)) {
        s.lostStatus[id] = 'gone';
      } else {
        s.lostStatus[id] = 'unfollow';
        if (res.data.user.username) s.renamed[id] = res.data.user.username;
      }
      s.verifyIndex++;
      s.pages++;
      if (s.verifyIndex >= s.verifyQueue.length) s.phase = 'done';
      await this.persist();
      return true;
    }
    return true;
  }

  _prepareVerify() {
    const s = this.state;
    if (!s.prevFollowerIds) { s.phase = 'done'; return; }
    const lost = s.prevFollowerIds.filter((id) => !this.fSet.has(id));
    s.verifyQueue = lost.slice(0, this.config.verifyLimit);
    s.verifyIndex = 0;
    s.phase = s.verifyQueue.length ? 'verify' : 'done';
    if (s.verifyQueue.length) {
      this.log('info', `Detectados ${lost.length} unfollows; verificando ${s.verifyQueue.length} (bloqueo/desactivación vs unfollow)`);
    }
  }

  async finish() {
    const s = this.state;
    const snap = {
      id: String(s.startedAt),
      ts: Date.now(),
      startedAt: s.startedAt,
      me: s.me,
      followers: s.followers,
      following: s.following,
      lostStatus: s.lostStatus,
      renamed: s.renamed,
      prevId: s.prevSnapshotId,
      requests: s.requests
    };
    this.status = 'done';
    await this.onFinish(snap);
    await store.clearScanState();
    this.state = null;
    this.log('success', `Snapshot guardado (${snap.followers.length} seguidores, ${snap.following.length} seguidos, ${snap.requests} peticiones)`);
    this.emit({ snapshot: snap });
  }
}
