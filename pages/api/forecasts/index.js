import { query } from '../../../lib/db';
import { route, bad, notFound, toId } from '../../../lib/http';
import { getRules } from '../../../lib/settings';
import { METRICS, parseAmount, isDate, vnToday, daysInclusive, prevMonthRange, periodClock, evaluateMetric, economics, diagnose } from '../../../lib/forecast';

const KEYS = METRICS.map(m => m.k);
// Ngày theo giờ Việt Nam
const inPeriod = col => `(${col} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN $1::date AND $2::date`;
const ROW = `id, campaign_id, to_char(period_start,'YYYY-MM-DD') AS period_start, to_char(period_end,'YYYY-MM-DD') AS period_end, ${KEYS.join(', ')}, note`;
const asRow = r => (r ? { ...r, ...Object.fromEntries(KEYS.map(k => [k, r[k] === null ? null : Number(r[k])])) } : null);

function scope(src) {
  const campaign_id = src.campaign_id ? toId(src.campaign_id) : null;
  const start = String(src.start || src.period_start || '');
  const end = String(src.end || src.period_end || '');
  if (!isDate(start) || !isDate(end) || end < start) bad('Khoảng thời gian không hợp lệ.');
  if (daysInclusive(start, end) > 400) bad('Kỳ forecast tối đa 400 ngày.');
  return { campaign_id, start, end };
}

const find = async (campaignId, start, end) => asRow((await query(
  `SELECT ${ROW} FROM forecasts WHERE COALESCE(campaign_id,0)=$1 AND period_start=$2 AND period_end=$3`,
  [campaignId || 0, start, end])).rows[0]);

async function actuals({ campaign_id, start, end }) {
  const p = [start, end, campaign_id];
  const by = a => `($3::int IS NULL OR ${a}.campaign_id=$3)`;
  const cohort = `SELECT * FROM samples s WHERE s.status<>'cancelled' AND ${inPeriod('COALESCE(s.shipped_at,s.delivered_at,s.posted_at)')} AND ${by('s')}`;
  const [s, v, fee, funnel, extra] = await Promise.all([
    query(`SELECT COUNT(*)::int AS samples, COALESCE(SUM(cost),0) AS sample_cost, COUNT(*) FILTER (WHERE cost<=0)::int AS no_cost FROM (${cohort}) x`, p),
    query(`SELECT COUNT(*)::int AS videos, COALESCE(SUM(v.views),0) AS views, COALESCE(SUM(v.orders),0) AS orders, COALESCE(SUM(v.gmv),0) AS gmv,
             COALESCE(SUM(v.gmv * COALESCE(d.commission_pct, c.commission_pct, 0) / 100),0) AS commission,
             COUNT(*) FILTER (WHERE v.views=0 AND v.gmv=0)::int AS no_stats,
             COUNT(*) FILTER (WHERE v.sample_id IS NULL)::int AS no_sample
           FROM videos v LEFT JOIN deals d ON d.id=v.deal_id LEFT JOIN campaigns c ON c.id=v.campaign_id
           WHERE v.status<>'rejected' AND ${inPeriod('v.created_at')} AND ${by('v')}`, p),
    query(`SELECT COALESCE(SUM(fee) FILTER (WHERE ${inPeriod('booked_at')}),0) AS fee_cost,
             COUNT(*) FILTER (WHERE booked_at IS NULL AND fee>0)::int AS fee_undated
           FROM deals d WHERE status IN ('booked','delivered','completed') AND ${by('d')}`, p),
    // Phễu lồng nhau trên cùng 1 nhóm mẫu: gửi ⊇ nhận ⊇ đăng ⊇ có đơn
    query(`SELECT COUNT(*)::int AS sent,
             COUNT(*) FILTER (WHERE delivered)::int AS delivered,
             COUNT(*) FILTER (WHERE delivered AND posted)::int AS posted,
             COUNT(*) FILTER (WHERE delivered AND posted AND ordered)::int AS ordered
           FROM (SELECT
             (x.delivered_at IS NOT NULL OR x.posted_at IS NOT NULL OR x.status IN ('delivered','overdue','posted') OR vv.n>0) AS delivered,
             (x.posted_at IS NOT NULL OR x.status='posted' OR vv.n>0) AS posted,
             vv.orders>0 AS ordered
             FROM (${cohort}) x
             CROSS JOIN LATERAL (SELECT COUNT(*) AS n, COALESCE(SUM(orders),0) AS orders FROM videos v WHERE v.sample_id=x.id AND v.status<>'rejected') vv) y`, p),
    campaign_id
      ? query(`SELECT COUNT(*)::int AS no_campaign FROM videos WHERE status<>'rejected' AND campaign_id IS NULL AND ${inPeriod('created_at')}`, [start, end])
      : { rows: [{ no_campaign: 0 }] },
  ]);
  const values = {};
  const raw = { ...s.rows[0], ...v.rows[0], ...fee.rows[0] };
  KEYS.forEach(k => { values[k] = Math.round(Number(raw[k])); });
  const f = funnel.rows[0];
  return {
    values,
    funnel: [f.sent, f.delivered, f.posted, f.ordered],
    quality: {
      samples: values.samples, videos: values.videos, no_cost: s.rows[0].no_cost, no_stats: v.rows[0].no_stats,
      no_sample: v.rows[0].no_sample, no_campaign: extra.rows[0].no_campaign, fee_undated: fee.rows[0].fee_undated,
    },
  };
}

async function read(req) {
  const sc = scope(req.query);
  const prevRange = prevMonthRange(sc.start);
  const [forecast, prev, act, rules, campaigns, saved] = await Promise.all([
    find(sc.campaign_id, sc.start, sc.end),
    find(sc.campaign_id, prevRange.start, prevRange.end),
    actuals(sc),
    getRules(),
    query(`SELECT id, name, to_char(start_date,'YYYY-MM-DD') AS start_date, to_char(end_date,'YYYY-MM-DD') AS end_date FROM campaigns ORDER BY created_at DESC`),
    query(`SELECT f.id, f.campaign_id, c.name AS campaign_name, to_char(f.period_start,'YYYY-MM-DD') AS period_start, to_char(f.period_end,'YYYY-MM-DD') AS period_end
           FROM forecasts f LEFT JOIN campaigns c ON c.id=f.campaign_id ORDER BY f.period_start DESC, f.id DESC LIMIT 30`),
  ]);
  const clock = periodClock(sc.start, sc.end, vnToday());
  const rows = METRICS.map(m => evaluateMetric(m, forecast ? forecast[m.k] : null, act.values[m.k], clock));
  const econ = economics(act.values, rules);
  const hasTarget = rows.some(r => r.target !== null);
  // CIR kế hoạch chỉ tính khi đủ cả GMV và 3 khoản chi, tránh tính thiếu
  const planned = forecast && ['gmv', 'sample_cost', 'fee_cost', 'commission'].every(k => forecast[k] !== null) ? economics(forecast, rules) : null;
  return {
    scope: sc, clock, forecast, prev, rows, econ, planned,
    funnel: act.funnel,
    diagnostics: diagnose({ rows, clock, funnel: act.funnel, quality: act.quality, econ, hasTarget }),
    campaigns: campaigns.rows, saved: saved.rows,
  };
}

async function save(req) {
  const b = req.body || {};
  const sc = scope(b);
  const values = METRICS.map(m => {
    const v = parseAmount(b[m.k]);
    if (Number.isNaN(v) || v >= 1e15) bad(`Target ${m.l} không hợp lệ.`);
    return v;
  });
  const note = String(b.note || '').trim().slice(0, 500);
  if (values.every(v => v === null) && !note) bad('Nhập ít nhất một target.');
  if (sc.campaign_id && !(await query('SELECT 1 FROM campaigns WHERE id=$1', [sc.campaign_id])).rows.length) notFound('Không tìm thấy chiến dịch.');
  const cols = ['campaign_id', 'period_start', 'period_end', ...KEYS, 'note'];
  await query(
    `INSERT INTO forecasts (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')})
     ON CONFLICT ((COALESCE(campaign_id,0)), period_start, period_end)
     DO UPDATE SET ${[...KEYS, 'note'].map(k => `${k}=EXCLUDED.${k}`).join(', ')}, updated_at=NOW()`,
    [sc.campaign_id, sc.start, sc.end, ...values, note]);
  return { ok: true };
}

async function remove(req) {
  const r = await query('DELETE FROM forecasts WHERE id=$1', [toId(req.query.id)]);
  if (!r.rowCount) notFound();
  return { ok: true };
}

export default route({ GET: read, POST: save, DELETE: remove }, { admin: true });
