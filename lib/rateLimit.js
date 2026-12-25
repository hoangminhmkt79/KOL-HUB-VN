// Giới hạn tần suất theo IP, đếm trong DB nên chạy được cả trên serverless (nhiều instance).
import { query } from './db';
import { HttpError } from './http';

// Vercel / reverse proxy đặt x-real-ip; x-forwarded-for thì chỉ tin phần tử cuối (do proxy gần nhất nối vào).
export const clientIp = req =>
  String(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',').pop() || req.socket?.remoteAddress || '').trim().slice(0, 64);

export async function rateLimit(req, bucket, max, windowSec) {
  let n = 0;
  try {
    const r = await query(
      `INSERT INTO rate_limits (key, n, reset_at) VALUES ($1, 1, NOW() + $2 * INTERVAL '1 second')
       ON CONFLICT (key) DO UPDATE SET
         n = CASE WHEN rate_limits.reset_at < NOW() THEN 1 ELSE rate_limits.n + 1 END,
         reset_at = CASE WHEN rate_limits.reset_at < NOW() THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END
       RETURNING n`,
      [`${bucket}:${clientIp(req)}`, windowSec]
    );
    n = r.rows[0].n;
  } catch (e) { console.error('rate limit skipped:', e.message); return; } // DB lỗi không được khoá admin
  if (n > max) throw new HttpError(429, 'Bạn thao tác quá nhiều lần — đợi vài phút rồi thử lại.');
}

export const resetRateLimit = (req, bucket) => query('DELETE FROM rate_limits WHERE key=$1', [`${bucket}:${clientIp(req)}`]).catch(() => {});
