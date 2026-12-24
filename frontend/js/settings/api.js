/* Запросы к серверу. */

export async function api(path, method, body) {
  const opts = { method: method || 'GET' };
  if (body !== undefined) {
    opts.headers = { 'Content-Type': 'application/json' };
    opts.body = JSON.stringify(body);
  }
  const r = await fetch(path, opts);
  let data = null;
  try { data = await r.json(); } catch (e) { /* not json */ }
  if (!r.ok) {
    let msg = data && data.detail;
    if (Array.isArray(msg)) msg = msg.map(x => x && (x.msg || JSON.stringify(x))).join('; ');
    if (msg && typeof msg === 'object') msg = JSON.stringify(msg);
    throw new Error(msg || ('Сервер ответил ' + r.status));
  }
  return data;
}
