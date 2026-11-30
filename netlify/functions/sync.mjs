/* Kho đồng bộ cho TYS.
 *
 * Nói đúng giao thức mà đối tượng Sync trong index.html đã chờ sẵn:
 *   POST { action:'get',  key }            -> { t, data }
 *   POST { action:'put',  key, data, t }   -> { ok, t }
 * Lỗi trả về { error: '...' }.
 *
 * `key` ở đây là token phiên đăng nhập do /api/auth cấp. Dữ liệu của mỗi
 * người nằm dưới uid của người đó, nên đổi mật khẩu hay đăng nhập máy mới
 * vẫn ra đúng dữ liệu cũ.
 */
import { getStore } from '@netlify/blobs';
import { uidFromToken } from './auth.mjs';

// Access-Control-Allow-Origin '*': bản desktop chạy từ ổ cứng nên gửi
// Origin: null. Không có rủi ro thêm vì mọi thao tác đều phải kèm token, và
// token nằm trong thân yêu cầu chứ không phải cookie — trình duyệt của người
// khác không tự gửi kèm được.
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    },
  });

export default async (req) => {
  if (req.method === 'OPTIONS') return json({ ok: true });
  if (req.method !== 'POST') return json({ error: 'Chỉ nhận POST' }, 405);

  let body;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return json({ error: 'Dữ liệu gửi lên không đọc được' }, 400);
  }

  const uid = await uidFromToken(body.key);
  // Chữ "Sai mã" là tín hiệu app dùng để xoá token hỏng và hỏi đăng nhập lại.
  if (!uid) return json({ error: 'Sai mã đăng nhập, hãy đăng nhập lại' }, 401);

  const store = getStore('tys-sync');
  const slot = 'u_' + uid;

  if (body.action === 'get') {
    // consistency 'strong': bắt buộc. Mặc định là nhất quán lỏng, máy vừa đẩy
    // lên mà máy kia đọc phải bản cũ thì nó tưởng mình mới hơn và ghi đè mất.
    const rec = await store.get(slot, { type: 'json', consistency: 'strong' });
    return json(rec ? { t: rec.t, data: rec.data } : { t: 0, data: null });
  }

  if (body.action === 'put') {
    const data = typeof body.data === 'string' ? body.data : null;
    if (!data) return json({ error: 'Thiếu dữ liệu' }, 400);
    const t = Number(body.t) || Date.now();
    await store.setJSON(slot, { t, data, at: new Date().toISOString() });
    return json({ ok: true, t });
  }

  return json({ error: 'Hành động không hợp lệ' }, 400);
};

export const config = { path: '/api/sync' };
