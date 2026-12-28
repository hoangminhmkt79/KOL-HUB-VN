import { query } from '../../../lib/db';
import { route, toInt } from '../../../lib/http';
import { vnToday } from '../../../lib/forecast';

const APPROVED = ['approved', 'in_campaign', 'sample_sent', 'content_posted', 'scaling'];

async function read(req) {
  const days = Math.min(90, Math.max(1, toInt(req.query.days, 30) || 30));
  const p = [vnToday(), days];
  const since = '$1::date - ($2::int - 1)';
  const [ev, first, ap] = await Promise.all([
    query(`SELECT step, cast_mode, source, SUM(n)::int AS n FROM funnel_events WHERE day >= ${since} GROUP BY 1,2,3`, p),
    query(`SELECT to_char(MIN(day),'YYYY-MM-DD') AS d FROM funnel_events`),
    // "Được duyệt" chỉ tính người đăng ký từ ngày bắt đầu đo, để không vượt mẫu số
    query(`SELECT cast_mode, COUNT(*)::int AS n FROM creators
           WHERE status = ANY($3) AND consent_at IS NOT NULL
             AND (consent_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= GREATEST(${since}, (SELECT MIN(day) FROM funnel_events))
           GROUP BY 1`, [...p, APPROVED]),
  ]);
  return { days, since: first.rows[0].d, events: ev.rows, approved: ap.rows };
}

export default route({ GET: read }, { admin: true });
