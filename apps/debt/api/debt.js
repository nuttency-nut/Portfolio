import { normalizeState } from '../model.js';

const MAX_BYTES = 3_000_000;
const error = (status, message) => Object.assign(new Error(message), { status });

async function readBody(req) {
  if (req.body !== undefined) {
    const text = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(text) > MAX_BYTES) throw error(413, 'Dữ liệu vượt quá 3 MB.');
    return JSON.parse(text);
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BYTES) throw error(413, 'Dữ liệu vượt quá 3 MB.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function config(req) {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/$/, '');
  const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  const owner = process.env.DEBT_OWNER_EMAIL?.trim().toLowerCase();
  const local = /^(localhost|td\.localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
  if (!url && !key && !owner && local && !process.env.VERCEL) return null;
  if (!url || !key?.startsWith('sb_publishable_') || !owner || !/^https:\/\/[^/]+$/.test(url)) {
    throw error(503, 'Chưa cấu hình kết nối Supabase.');
  }
  return { url, key, owner };
}

function cookies(req) {
  const result = {};
  for (const entry of (req.headers.cookie || '').split(';')) {
    const split = entry.indexOf('=');
    if (split < 0) continue;
    try { result[entry.slice(0, split).trim()] = decodeURIComponent(entry.slice(split + 1)); } catch { /* Ignore malformed cookies. */ }
  }
  return result;
}

function setSession(req, res, session = null) {
  const local = /^(localhost|td\.localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
  const suffix = `; Path=/api/debt; HttpOnly; SameSite=Strict${process.env.VERCEL || !local ? '; Secure' : ''}`;
  res.setHeader('Set-Cookie', [
    `td_access=${encodeURIComponent(session?.access_token || '')}; Max-Age=${session ? Math.min(session.expires_in || 3600, 86400) : 0}${suffix}`,
    `td_refresh=${encodeURIComponent(session?.refresh_token || '')}; Max-Age=${session ? 60 * 60 * 24 * 30 : 0}${suffix}`
  ]);
}

async function upstream(settings, path, { token, method = 'GET', body, headers = {} } = {}) {
  try {
    return await fetch(settings.url + path, {
      method,
      headers: { apikey: settings.key, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(10_000)
    });
  } catch { throw error(502, 'Không kết nối được Supabase. Thử lại sau.'); }
}

async function authenticate(req, res, settings) {
  const stored = cookies(req);
  let token = stored.td_access;
  let userResponse = token ? await upstream(settings, '/auth/v1/user', { token }) : null;
  if (!userResponse || [401, 403].includes(userResponse.status)) {
    if (!stored.td_refresh) return null;
    const refreshed = await upstream(settings, '/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: stored.td_refresh } });
    if (!refreshed.ok) {
      if (refreshed.status >= 500 || refreshed.status === 429) throw error(503, 'Chưa thể làm mới phiên đăng nhập. Thử lại sau.');
      setSession(req, res); return null;
    }
    const session = await refreshed.json();
    token = session.access_token;
    userResponse = await upstream(settings, '/auth/v1/user', { token });
    setSession(req, res, session);
  }
  if (!userResponse.ok) throw error(502, 'Chưa xác minh được phiên đăng nhập.');
  const user = await userResponse.json();
  if (!user.id || user.email?.toLowerCase() !== settings.owner) {
    setSession(req, res); throw error(403, 'Tài khoản không có quyền truy cập.');
  }
  return { token, user };
}

export default async function debt(req, res) {
  const reply = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Cookie' });
    res.end(JSON.stringify(body));
  };
  try {
    const action = new URL(req.url, 'http://localhost').searchParams.get('action') || 'session';
    const methods = { session: 'GET', login: 'POST', logout: 'POST', state: 'GET, PUT' };
    if (!methods[action]) return reply(404, { message: 'Không tìm thấy yêu cầu.' });
    if (!methods[action].split(', ').includes(req.method)) {
      res.setHeader('Allow', methods[action]); return reply(405, { message: 'Phương thức không được hỗ trợ.' });
    }
    if (req.method !== 'GET') {
      let origin;
      try { origin = new URL(req.headers.origin); } catch { throw error(403, 'Vui lòng thao tác trên ứng dụng.'); }
      if (origin.host !== req.headers.host || !['https:', 'http:'].includes(origin.protocol) || req.headers['sec-fetch-site'] === 'cross-site') throw error(403, 'Vui lòng thao tác trên ứng dụng.');
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw error(415, 'Yêu cầu phải ở định dạng JSON.');
    }
    const settings = config(req);
    if (!settings) return action === 'session' ? reply(200, { mode: 'local' }) : reply(503, { message: 'Chưa cấu hình Supabase.' });
    if (action === 'login') {
      const body = await readBody(req);
      if (typeof body?.email !== 'string' || body.email.trim().toLowerCase() !== settings.owner || typeof body.password !== 'string' || !body.password || body.password.length > 1024) throw error(401, 'Email hoặc mật khẩu không đúng.');
      const signedIn = await upstream(settings, '/auth/v1/token?grant_type=password', { method: 'POST', body: { email: body.email.trim(), password: body.password } });
      if (!signedIn.ok) throw error(signedIn.status === 429 ? 429 : signedIn.status >= 500 ? 502 : 401, signedIn.status === 429 ? 'Đăng nhập quá nhiều lần. Vui lòng chờ rồi thử lại.' : 'Chưa đăng nhập được. Kiểm tra email và mật khẩu.');
      const session = await signedIn.json();
      if (session.user?.email?.toLowerCase() !== settings.owner || !session.access_token || !session.refresh_token) throw error(403, 'Tài khoản không có quyền truy cập.');
      setSession(req, res, session);
      return reply(200, { mode: 'cloud', user: { email: session.user.email } });
    }
    const auth = await authenticate(req, res, settings);
    if (action === 'session') return reply(200, { mode: 'cloud', user: auth ? { email: auth.user.email } : null });
    if (action === 'logout') {
      if (auth) {
        const result = await upstream(settings, '/auth/v1/logout?scope=local', { token: auth.token, method: 'POST' });
        if (!result.ok && result.status !== 401) throw error(502, 'Chưa đăng xuất được. Thử lại sau.');
      }
      setSession(req, res); return reply(200, { ok: true });
    }
    if (!auth) throw error(401, 'Phiên đăng nhập đã hết hạn. Đăng nhập lại để tiếp tục.');
    const table = '/rest/v1/debt_plans';
    const filter = `?user_id=eq.${encodeURIComponent(auth.user.id)}`;
    if (req.method === 'GET') {
      const result = await upstream(settings, table + filter + '&select=data,revision&limit=1', { token: auth.token });
      if (!result.ok) throw error(502, 'Chưa tải được dữ liệu. Kiểm tra thiết lập database.');
      const rows = await result.json();
      return reply(200, rows[0] || { data: null, revision: 0 });
    }
    const body = await readBody(req);
    if (!Number.isSafeInteger(body?.revision) || body.revision < 0) throw error(400, 'Phiên bản dữ liệu không hợp lệ.');
    let data;
    try { data = body.data === null ? null : normalizeState(body.data); }
    catch { throw error(400, 'Kế hoạch trả nợ không hợp lệ.'); }
    const result = await upstream(settings, table + (body.revision ? filter + `&revision=eq.${body.revision}&select=revision` : '?select=revision'), {
      token: auth.token,
      method: body.revision ? 'PATCH' : 'POST',
      headers: { Prefer: 'return=representation' },
      body: body.revision ? { data } : { user_id: auth.user.id, data }
    });
    if (result.status === 409) throw error(409, 'Dữ liệu đã thay đổi trên thiết bị khác. Tải lại trang trước khi lưu.');
    if (!result.ok) throw error(502, 'Chưa lưu được lên Supabase. Dữ liệu đang nhập được giữ nguyên.');
    const rows = await result.json();
    if (!rows.length) throw error(409, 'Dữ liệu đã thay đổi trên thiết bị khác. Tải lại trang trước khi lưu.');
    return reply(200, { revision: rows[0].revision });
  } catch (cause) {
    // Never expose tokens, credentials, database payloads or upstream error text.
    return reply(cause.status || (cause instanceof SyntaxError ? 400 : 500), { message: cause.status ? cause.message : cause instanceof SyntaxError ? 'JSON không hợp lệ.' : 'Chưa xử lý được yêu cầu. Thử lại sau.' });
  }
}
