// Orbit · Service worker (Manifest V3)
// - Abre/enfoca el dashboard al pulsar el icono.
// - Ejecuta las peticiones a la API web de Instagram DENTRO de una pestaña de instagram.com
//   (contexto first-party: usa tu sesión y cookies reales, nunca tu contraseña).
// - Hace de proxy de imágenes de perfil (CDN) para evitar bloqueos CORP.

const DASHBOARD_URL = chrome.runtime.getURL('dashboard.html');
const IG_ORIGIN = 'https://www.instagram.com';
const IG_APP_ID = '936619743392459';

let igTabId = null;

chrome.action.onClicked.addListener(async () => {
  const tabs = await chrome.tabs.query({ url: DASHBOARD_URL });
  if (tabs.length) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    await chrome.windows.update(tabs[0].windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: DASHBOARD_URL });
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === igTabId) igTabId = null;
});

function waitForTabComplete(tabId, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('La pestaña de Instagram tardó demasiado en cargar.'));
    }, timeoutMs);
    function listener(id, info) {
      if (id === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId).then((t) => {
      if (t.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }).catch(() => {});
  });
}

async function getInstagramTab() {
  if (igTabId !== null) {
    try {
      const t = await chrome.tabs.get(igTabId);
      if (t && t.url && t.url.startsWith(IG_ORIGIN)) {
        if (t.status !== 'complete') await waitForTabComplete(t.id);
        return t;
      }
    } catch (_) { igTabId = null; }
  }
  const existing = await chrome.tabs.query({ url: `${IG_ORIGIN}/*` });
  const ready = existing.find((t) => !t.discarded) || existing[0];
  if (ready) {
    igTabId = ready.id;
    if (ready.discarded) await chrome.tabs.reload(ready.id);
    await waitForTabComplete(ready.id);
    return ready;
  }
  const created = await chrome.tabs.create({ url: `${IG_ORIGIN}/`, active: false });
  igTabId = created.id;
  try { await chrome.tabs.update(created.id, { autoDiscardable: false }); } catch (_) {}
  await waitForTabComplete(created.id);
  return created;
}

async function getCookies() {
  const all = await chrome.cookies.getAll({ domain: 'instagram.com' });
  return Object.fromEntries(all.map((c) => [c.name, c.value]));
}

async function getSession() {
  const c = await getCookies();
  return {
    ok: true,
    loggedIn: Boolean(c.sessionid && c.ds_user_id),
    userId: c.ds_user_id || null,
    hasCsrf: Boolean(c.csrftoken)
  };
}

// Función serializada que se ejecuta en el contexto de instagram.com
async function pageFetch(url, csrf, appId) {
  const t0 = performance.now();
  try {
    const r = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: {
        'x-ig-app-id': appId,
        'x-csrftoken': csrf || '',
        'x-requested-with': 'XMLHttpRequest',
        'x-asbd-id': '129477',
        accept: 'application/json'
      }
    });
    const text = await r.text();
    let data = null;
    try { data = JSON.parse(text); } catch (_) { data = null; }
    return {
      ok: r.ok,
      status: r.status,
      data,
      snippet: data ? null : text.slice(0, 240),
      redirected: r.redirected,
      ms: Math.round(performance.now() - t0)
    };
  } catch (e) {
    return { ok: false, status: 0, data: null, error: String(e && e.message || e), ms: Math.round(performance.now() - t0) };
  }
}

async function igFetch(url) {
  const started = Date.now();
  if (!url.startsWith(IG_ORIGIN + '/')) {
    return { ok: false, status: 0, error: 'URL no permitida', ms: 0 };
  }
  try {
    const cookies = await getCookies();
    if (!cookies.sessionid) {
      return { ok: false, status: 401, data: { message: 'login_required' }, error: 'No hay sesión activa de Instagram', ms: 0 };
    }
    const tab = await getInstagramTab();
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: pageFetch,
      args: [url, cookies.csrftoken || '', IG_APP_ID]
    });
    if (!injection || !injection.result) {
      return { ok: false, status: 0, error: 'Sin respuesta del script inyectado', ms: Date.now() - started };
    }
    return injection.result;
  } catch (e) {
    igTabId = null;
    return { ok: false, status: 0, error: String(e && e.message || e), ms: Date.now() - started };
  }
}

async function proxyImage(url) {
  try {
    const u = new URL(url);
    if (!/(\.cdninstagram\.com|\.fbcdn\.net)$/.test(u.hostname)) return { ok: false };
    const r = await fetch(url, { credentials: 'omit' });
    if (!r.ok) return { ok: false };
    const buf = new Uint8Array(await r.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    }
    const type = r.headers.get('content-type') || 'image/jpeg';
    return { ok: true, dataUrl: `data:${type};base64,${btoa(bin)}` };
  } catch (_) {
    return { ok: false };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  const handlers = {
    'ig:session': () => getSession(),
    'ig:fetch': () => igFetch(msg.url),
    'ig:image': () => proxyImage(msg.url),
    'ig:openTab': () => chrome.tabs.create({ url: `${IG_ORIGIN}/`, active: true }).then(() => ({ ok: true }))
  };
  const handler = handlers[msg && msg.type];
  if (!handler) return false;
  handler()
    .then(sendResponse)
    .catch((e) => sendResponse({ ok: false, status: 0, error: String(e && e.message || e) }));
  return true;
});
