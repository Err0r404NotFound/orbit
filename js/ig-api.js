// Cliente de la API web interna de Instagram (vía service worker + pestaña instagram.com)

export const IG = 'https://www.instagram.com';

function send(msg) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (res) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, status: 0, error: chrome.runtime.lastError.message, ms: 0 });
        } else {
          resolve(res);
        }
      });
    } catch (e) {
      resolve({ ok: false, status: 0, error: String(e), ms: 0 });
    }
  });
}

export const getSession = () => send({ type: 'ig:session' });
export const igGet = (path) => send({ type: 'ig:fetch', url: IG + path });
export const proxyImage = (url) => send({ type: 'ig:image', url });
export const openInstagram = () => send({ type: 'ig:openTab' });

const q = (max) => (max ? `&max_id=${encodeURIComponent(max)}` : '');
export const followersPath = (id, max) => `/api/v1/friendships/${id}/followers/?count=50&search_surface=follow_list_page${q(max)}`;
export const followingPath = (id, max) => `/api/v1/friendships/${id}/following/?count=100${q(max)}`;
export const userInfoPath = (id) => `/api/v1/users/${id}/info/`;
export const currentUserPath = () => '/api/v1/accounts/current_user/?edit=true';
export const webProfilePath = (username) => `/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`;

export function normalizeUser(u) {
  return {
    id: String(u.pk ?? u.pk_id ?? u.id),
    username: u.username || '',
    full_name: u.full_name || '',
    pic: u.profile_pic_url || '',
    is_private: Boolean(u.is_private),
    is_verified: Boolean(u.is_verified),
    anon_pic: Boolean(u.has_anonymous_profile_picture)
  };
}

export function normalizeMe(u) {
  return {
    id: String(u.pk ?? u.pk_id ?? u.id),
    username: u.username || '',
    full_name: u.full_name || '',
    pic: (u.hd_profile_pic_url_info && u.hd_profile_pic_url_info.url) || u.profile_pic_url || '',
    follower_count: Number(u.follower_count || 0),
    following_count: Number(u.following_count || 0),
    is_private: Boolean(u.is_private),
    is_verified: Boolean(u.is_verified)
  };
}

// Traduce cualquier respuesta a { ok } o a un error explicado en lenguaje claro.
export function classifyResponse(res) {
  if (!res) {
    return { ok: false, kind: 'network', retryable: true, code: 0,
      title: 'Sin respuesta',
      message: 'El service worker no devolvió respuesta. Recarga la extensión o el dashboard y reanuda.' };
  }
  const st = res.status;
  const d = res.data;
  const msg = String((d && (d.message || d.feedback_message)) || res.error || res.snippet || '');

  if (res.ok && d && d.status !== 'fail') return { ok: true };

  if (st === 429 || /wait a few minutes|please wait|rate.?limit|too many/i.test(msg)) {
    return { ok: false, kind: 'ratelimit', retryable: false, code: st || 429,
      title: 'Instagram limitó las peticiones (HTTP 429)',
      message: 'Se hicieron demasiadas solicitudes en poco tiempo. El escaneo se pausó automáticamente y tu progreso está guardado. Espera entre 15 y 30 minutos antes de pulsar «Reanudar».' };
  }
  if (/checkpoint|challenge/i.test(msg)) {
    return { ok: false, kind: 'checkpoint', retryable: false, code: st,
      title: 'Instagram pide una verificación de seguridad',
      message: 'Abre instagram.com en una pestaña, completa el desafío (código, captcha o confirmación) y después pulsa «Reanudar».' };
  }
  if (st === 401 || st === 403 || /login_required|not.?logged/i.test(msg) || (res.ok && !d && res.redirected)) {
    return { ok: false, kind: 'auth', retryable: false, code: st,
      title: 'Sesión de Instagram no válida',
      message: 'No hay una sesión activa o expiró. Inicia sesión en instagram.com en este navegador y pulsa «Reanudar».' };
  }
  if (st === 404 || /user not found|not found/i.test(msg)) {
    return { ok: false, kind: 'notfound', retryable: false, code: 404,
      title: 'Recurso no encontrado',
      message: 'Instagram devolvió 404 (la cuenta no existe, está desactivada o te bloqueó).' };
  }
  if (st === 0) {
    return { ok: false, kind: 'network', retryable: true, code: 0,
      title: 'Error de red',
      message: `No se pudo contactar con Instagram (${res.error || 'conexión interrumpida'}). Revisa tu conexión y reanuda.` };
  }
  if (st >= 500) {
    return { ok: false, kind: 'server', retryable: true, code: st,
      title: `Error del servidor de Instagram (HTTP ${st})`,
      message: 'Instagram tiene problemas temporales. Espera unos minutos y reanuda.' };
  }
  if (res.ok && !d) {
    return { ok: false, kind: 'parse', retryable: false, code: st,
      title: 'Respuesta inesperada',
      message: 'Instagram devolvió HTML en lugar de JSON (posible redirección a login). Abre instagram.com, comprueba tu sesión y reanuda.' };
  }
  return { ok: false, kind: 'unknown', retryable: st >= 400 && st < 500 ? false : true, code: st,
    title: `Error inesperado (HTTP ${st})`,
    message: msg ? `Instagram respondió: «${msg.slice(0, 200)}»` : 'Respuesta desconocida de Instagram.' };
}
