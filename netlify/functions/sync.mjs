/* Kho đồng bộ cho TYS.
 *
 * Nói đúng giao thức mà đối tượng Sync trong index.html đã chờ sẵn:
 *   POST { action:'get',  key }            -> { t, data }
 *   POST { action:'put',  key, data, t }   -> { ok, t }
 * Lỗi trả về { error: '...' }.
 *
 * Mỗi người một mã bí mật 36 ký tự do máy tự sinh; mã đó là khoá của kho.
 * Ai có mã thì đọc ghi được dữ liệu của mã đó, nên đừng chia mã cho người khác.
 */
import { getStore } from '@netlify/blobs';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Chỉ nhận POST' }, 405);

  let body;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return json({ error: 'Dữ liệu gửi lên không đọc được' }, 400);
  }

  const key = String(body.key || '');
  // Mã do app sinh ra là 36 ký tự chữ-số. Chặn mọi thứ khác để không ai dùng
  // mã lạ làm đường dẫn trong kho.
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(key)) return json({ error: 'Sai mã bí mật' }, 400);

  const store = getStore('tys-sync');

  if (body.action === 'get') {
    // consistency 'strong': bắt buộc. Mặc định là nhất quán lỏng, máy vừa đẩy
    // lên mà máy kia đọc phải bản cũ thì nó tưởng mình mới hơn và ghi đè mất.
    const rec = await store.get(key, { type: 'json', consistency: 'strong' });
    return json(rec ? { t: rec.t, data: rec.data } : { t: 0, data: null });
  }

  if (body.action === 'put') {
    const data = typeof body.data === 'string' ? body.data : null;
    if (!data) return json({ error: 'Thiếu dữ liệu' }, 400);
    const t = Number(body.t) || Date.now();
    await store.setJSON(key, { t, data, at: new Date().toISOString() });
    return json({ ok: true, t });
  }

  return json({ error: 'Hành động không hợp lệ' }, 400);
};

export const config = { path: '/api/sync' };
