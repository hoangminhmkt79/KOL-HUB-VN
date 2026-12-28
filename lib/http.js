const { isAdmin } = require('./auth');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// route({ GET, POST, ... }, { admin: true | ['GET'] })
//  admin: true  → mọi method cần đăng nhập admin
//  admin: [...] → chỉ các method liệt kê cần admin
function route(handlers, opts = {}) {
  return async (req, res) => {
    const fn = handlers[req.method];
    if (!fn) {
      res.setHeader('Allow', Object.keys(handlers));
      return res.status(405).json({ error: 'Method không hỗ trợ.' });
    }
    const needAdmin = opts.admin === true || (Array.isArray(opts.admin) && opts.admin.includes(req.method));
    if (needAdmin && !isAdmin(req)) return res.status(401).json({ error: 'Chưa đăng nhập.' });
    try {
      const out = await fn(req, res);
      if (out !== undefined && !res.headersSent) res.status(200).json(out);
    } catch (e) {
      if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
      if (e.code === '23505') return res.status(409).json({ error: 'Dữ liệu bị trùng.' });
      if (e.code === '42P01' || e.code === '42703') return res.status(500).json({ error: 'Database chưa được nâng cấp. Vào Automation → Khởi tạo DB.' });
      // 22xxx = dữ liệu sai kiểu / tràn số / ngày sai; 23503 = tham chiếu bản ghi không tồn tại
      if (/^22/.test(e.code || '') || e.code === '23503') return res.status(400).json({ error: 'Dữ liệu không hợp lệ.' });
      console.error(e);
      return res.status(500).json({ error: 'Lỗi server.' });
    }
  };
}

const bad = msg => { throw new HttpError(400, msg); };
const notFound = (msg = 'Không tìm thấy.') => { throw new HttpError(404, msg); };
const MAX_INT = 2147483647;          // cột INTEGER
const MAX_MONEY = 99999999999999;    // cột NUMERIC(14,0)
const toInt = (v, d = 0, max = MAX_INT) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.max(-max, Math.min(n, max)) : d; };
const toId = v => { const n = toInt(v, NaN); if (!Number.isFinite(n) || n <= 0 || Number(v) > MAX_INT) bad('ID không hợp lệ.'); return n; };
// Ngày từ client: rỗng → null, sai → 400
const toDate = (v, label = 'Ngày') => {
  if (!v) return null;
  const d = new Date(v);
  const ymd = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/); // chặn 30/02 bị JS tự cộng sang tháng sau
  if (isNaN(d) || d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 2100 || (ymd && new Date(`${ymd[0]}T00:00:00Z`).getUTCDate() !== Number(ymd[3]))) bad(`${label} không hợp lệ.`);
  return d;
};

module.exports = { route, HttpError, bad, notFound, toInt, toId, toDate, MAX_INT, MAX_MONEY };
