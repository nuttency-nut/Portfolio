import debt from '../apps/debt/api/debt.js';

// One deployment, but the financial API is available only on the debt host.
export default async function handler(req, res) {
  let hostname;
  try { hostname = new URL('http://' + req.headers.host).hostname.toLowerCase().replace(/\.$/, ''); } catch { /* Reject invalid hosts. */ }
  if (!['td.anhduy.info', 'td.localhost'].includes(hostname)) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ message: 'Không tìm thấy yêu cầu.' }));
    return;
  }
  return debt(req, res);
}
