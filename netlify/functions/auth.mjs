/* Tài khoản cho TYS: đăng ký, đăng nhập, đăng xuất.
 *
 *   POST { action:'register', email, password } -> { token, email }
 *   POST { action:'login',    email, password } -> { token, email }
 *   POST { action:'logout',   token }           -> { ok }
 *   POST { action:'me',       token }           -> { email }
 *
 * Mật khẩu không bao giờ được lưu thẳng: băm PBKDF2-SHA256 120k vòng với muối
 * riêng từng người. Token phiên là 48 ký tự ngẫu nhiên, hết hạn sau 180 ngày.
 */
import { getStore } from '@netlify/blobs';
import { createHash, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto';

const DAY = 86400e3;
const TOKEN_DAYS = 180;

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

const emailKey = (email) => createHash('sha256').update(email).digest('hex');
const hashPw = (pw, salt) => pbkdf2Sync(pw, salt, 120000, 32, 'sha256').toString('hex');

const sameHash = (a, b) => {
  const x = Buffer.from(String(a), 'utf8');
  const y = Buffer.from(String(b), 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
};

export async function issueToken(uid) {
  const token = randomBytes(24).toString('hex');
  await getStore('tys-tokens').setJSON(token, { uid, exp: Date.now() + TOKEN_DAYS * DAY });
  return token;
}

/** Dùng chung với hàm đồng bộ: token -> uid, hoặc null nếu sai/hết hạn. */
export async function uidFromToken(token) {
  if (!/^[a-f0-9]{48}$/.test(String(token || ''))) return null;
  const rec = await getStore('tys-tokens').get(token, { type: 'json', consistency: 'strong' });
  if (!rec || !rec.uid) return null;
  if (rec.exp && rec.exp < Date.now()) return null;
  return rec.uid;
}

export default async (req) => {
  if (req.method === 'OPTIONS') return json({ ok: true });
  if (req.method !== 'POST') return json({ error: 'Chỉ nhận POST' }, 405);

  let body;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return json({ error: 'Dữ liệu gửi lên không đọc được' }, 400);
  }

  const users = getStore('tys-users');
  const action = body.action;

  if (action === 'logout') {
    if (/^[a-f0-9]{48}$/.test(String(body.token || ''))) {
      await getStore('tys-tokens').delete(body.token).catch(() => {});
    }
    return json({ ok: true });
  }

  if (action === 'me') {
    const uid = await uidFromToken(body.token);
    if (!uid) return json({ error: 'Phiên đăng nhập đã hết hạn' }, 401);
    return json({ ok: true, uid });
  }

  const email = String(body.email || '').replace(/\s+/g, '').toLowerCase();
  const password = String(body.password || '');

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Email không hợp lệ. Kiểm tra lại, email phải có dạng ten@gmail.com' }, 400);
  if (password.length < 6) return json({ error: 'Mật khẩu phải từ 6 ký tự trở lên' }, 400);

  const ukey = emailKey(email);

  if (action === 'register') {
    const existing = await users.get(ukey, { type: 'json', consistency: 'strong' });
    if (existing) return json({ error: 'Email này đã được đăng ký. Hãy đăng nhập.' }, 409);

    const salt = randomBytes(16).toString('hex');
    const uid = randomBytes(12).toString('hex');
    await users.setJSON(ukey, { uid, salt, hash: hashPw(password, salt), at: new Date().toISOString() });
    return json({ token: await issueToken(uid), email });
  }

  if (action === 'login') {
    const rec = await users.get(ukey, { type: 'json', consistency: 'strong' });
    // Cùng một thông báo cho sai email lẫn sai mật khẩu, để không ai dò được
    // email nào đã đăng ký.
    if (!rec || !sameHash(hashPw(password, rec.salt), rec.hash)) {
      return json({ error: 'Email hoặc mật khẩu không đúng' }, 401);
    }
    return json({ token: await issueToken(rec.uid), email });
  }

  return json({ error: 'Hành động không hợp lệ' }, 400);
};

export const config = { path: '/api/auth' };
