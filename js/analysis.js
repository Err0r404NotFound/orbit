// Cruce de datos, clasificación y detección de cuentas fantasma.

const VOWELS = /[aeiouy]/i;

export function ghostReasons(u) {
  const reasons = [];
  let score = 0;
  const name = (u.username || '').toLowerCase();
  if (u.anon_pic) { reasons.push('Sin foto'); score += 2; }
  if (/\d{4,}$/.test(name)) { reasons.push('Sufijo numérico'); score += 1; }
  const digits = (name.match(/\d/g) || []).length;
  if (name.length && digits / name.length > 0.4) { reasons.push('Muchos dígitos'); score += 1; }
  const letters = name.replace(/[^a-z]/g, '');
  if (/[bcdfghjklmnpqrstvwxz]{5,}/.test(letters) || (letters.length >= 8 && !VOWELS.test(letters))) {
    reasons.push('Nombre aleatorio'); score += 1;
  }
  if (/[._]{2,}/.test(name) || /^[._]|[._]$/.test(name)) { reasons.push('Patrón raro'); score += 1; }
  if (!u.full_name && u.anon_pic) { reasons.push('Perfil vacío'); score += 1; }
  if (/(bot|follow|f4f|l4l|promo|sale|crypto|cash)/.test(name)) { reasons.push('Palabras spam'); score += 1; }
  return { reasons, score, isGhost: score >= 2 };
}

export function analyze(cur, prev, whitelist = {}) {
  if (!cur) return null;
  const followers = new Map(cur.followers.map((u, i) => [u.id, { ...u, _fo: i }]));
  const following = new Map(cur.following.map((u, i) => [u.id, { ...u, _fi: i }]));
  const all = new Map();
  for (const [id, u] of followers) all.set(id, { ...u });
  for (const [id, u] of following) all.set(id, { ...(all.get(id) || {}), ...u });

  const prevFollowers = prev ? new Map(prev.followers.map((u, i) => [u.id, { ...u, _po: i }])) : null;
  const statusValid = prev && cur.prevId === prev.id;

  const decorate = (u) => {
    const g = ghostReasons(u);
    return {
      ...u,
      followsYou: followers.has(u.id),
      youFollow: following.has(u.id),
      isNew: Boolean(prevFollowers && followers.has(u.id) && !prevFollowers.has(u.id)),
      whitelisted: Boolean(whitelist[u.id]),
      ghost: g,
      order: u._fo ?? u._fi ?? u._po ?? 0
    };
  };

  const users = new Map([...all].map(([id, u]) => [id, decorate(u)]));
  const L = { notback: [], mutual: [], fans: [], new: [], lost: [], ghosts: [], verified: [], whitelist: [] };
  let notbackWl = 0;

  for (const u of users.values()) {
    if (u.youFollow && !u.followsYou) {
      if (u.whitelisted) notbackWl++; else L.notback.push({ ...u, order: u._fi });
    }
    if (u.youFollow && u.followsYou) L.mutual.push(u);
    if (u.followsYou && !u.youFollow) L.fans.push({ ...u, order: u._fo });
    if (u.isNew) L.new.push({ ...u, order: u._fo });
    if (u.ghost.isGhost) L.ghosts.push(u);
    if (u.is_verified) L.verified.push(u);
    if (u.whitelisted) L.whitelist.push(u);
  }

  if (prevFollowers) {
    for (const [id, pu] of prevFollowers) {
      if (followers.has(id)) continue;
      const base = decorate(pu);
      const status = statusValid ? (cur.lostStatus || {})[id] : undefined;
      const newName = statusValid ? (cur.renamed || {})[id] : undefined;
      L.lost.push({
        ...base,
        followsYou: false,
        youFollow: following.has(id),
        lostStatus: status || 'unverified',
        renamedTo: newName && newName !== pu.username ? newName : null,
        order: pu._po
      });
    }
  }

  const nFollowers = cur.followers.length;
  const nFollowing = cur.following.length;
  const stats = {
    followers: nFollowers,
    following: nFollowing,
    mutual: L.mutual.length,
    notback: L.notback.length,
    notbackWl,
    fans: L.fans.length,
    gained: L.new.length,
    lost: L.lost.length,
    ghosts: L.ghosts.length,
    verified: L.verified.length,
    ratio: nFollowing ? nFollowers / nFollowing : 0,
    reciprocity: nFollowing ? (L.mutual.length / nFollowing) * 100 : 0,
    notbackPct: nFollowing ? (L.notback.length / nFollowing) * 100 : 0,
    deltaFollowers: prev ? nFollowers - prev.followers.length : null,
    deltaFollowing: prev ? nFollowing - prev.following.length : null,
    hasPrev: Boolean(prev)
  };
  return { lists: L, stats, users };
}

export function snapshotMeta(snap, prev) {
  const curF = new Set(snap.followers.map((u) => u.id));
  const curG = new Set(snap.following.map((u) => u.id));
  let mutual = 0;
  for (const id of curG) if (curF.has(id)) mutual++;
  let gained = 0, lost = 0;
  if (prev) {
    const pf = new Set(prev.followers.map((u) => u.id));
    for (const id of curF) if (!pf.has(id)) gained++;
    for (const id of pf) if (!curF.has(id)) lost++;
  }
  return {
    id: snap.id,
    ts: snap.ts,
    userId: snap.me.id,
    username: snap.me.username,
    followers: snap.followers.length,
    following: snap.following.length,
    mutual,
    gained,
    lost
  };
}
