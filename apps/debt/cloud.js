export async function request(action, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(`/api/debt?action=${action}`, {
      method, credentials: 'same-origin', cache: 'no-store',
      ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(25_000)
    });
  } catch { throw Error('Mất kết nối. Giữ trang này và thử lưu lại.'); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(Error(result.message || 'Chưa xử lý được yêu cầu. Thử lại sau.'), { status: response.status });
  return result;
}
