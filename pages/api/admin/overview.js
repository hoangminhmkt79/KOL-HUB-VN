import { query } from '../../../lib/db';
import { route } from '../../../lib/http';
import { getRules } from '../../../lib/settings';

const ACTIVE = `('approved','in_campaign','sample_sent','content_posted','scaling','inactive')`;
const SHIPPED = `('shipped','delivered','overdue','posted')`;
const VN_TODAY = `(NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;
const vnDate = col => `(${col} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;

async function overview() {
  const sla = Number((await getRules()).content_sla_days) || 7;
  const [funnel, kpi, perf, overdue, dueSoon, top, events, trend, pending] = await Promise.all([
    query(`SELECT
      COUNT(*) FILTER (WHERE status<>'prospect')::int AS applied,
      COUNT(*) FILTER (WHERE status IN ${ACTIVE})::int AS approved,
      COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM samples s WHERE s.creator_id=c.id AND s.status IN ('shipped','delivered','overdue','posted')))::int AS sampled,
      COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM videos v WHERE v.creator_id=c.id AND v.status<>'rejected'))::int AS posted,
      COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM videos v WHERE v.creator_id=c.id AND v.status<>'rejected' AND v.gmv>0))::int AS converted,
      COUNT(*) FILTER (WHERE status='prospect')::int AS prospects
      FROM creators c`),
    query(`SELECT
      (SELECT COUNT(*)::int FROM creators WHERE status IN ('applied','pending')) AS to_review,
      (SELECT COUNT(*)::int FROM samples WHERE status='approved') AS to_ship,
      (SELECT COUNT(*)::int FROM samples WHERE status='shipped') AS in_transit,
      (SELECT COUNT(*)::int FROM samples WHERE status='overdue') AS overdue,
      (SELECT COUNT(*)::int FROM videos WHERE status='submitted') AS videos_to_review,
      (SELECT COUNT(*)::int FROM videos WHERE status<>'rejected' AND created_at > NOW() - INTERVAL '7 days') AS videos_7d,
      (SELECT COUNT(*)::int FROM unmatched_orders) AS unmatched,
      (SELECT COALESCE(SUM(gmv),0) FROM videos WHERE status<>'rejected') AS gmv,
      (SELECT COALESCE(SUM(cost),0) FROM samples WHERE status IN ${SHIPPED}) AS sample_spend,
      (SELECT COALESCE(SUM(fee),0) FROM deals WHERE status IN ('booked','delivered','completed')) AS fee_cost,
      (SELECT COALESCE(SUM(v.gmv * COALESCE(d.commission_pct, c.commission_pct, 0) / 100),0)
         FROM videos v LEFT JOIN deals d ON d.id=v.deal_id LEFT JOIN campaigns c ON c.id=v.campaign_id WHERE v.status<>'rejected') AS commission,
      (SELECT COALESCE(SUM(views),0) FROM videos WHERE status<>'rejected') AS views`),
    query(`SELECT
      COUNT(*) FILTER (WHERE status IN ('delivered','overdue','posted') AND COALESCE(content_due_at, delivered_at + $1 * INTERVAL '1 day') <= NOW())::int AS delivered,
      COUNT(*) FILTER (WHERE status='posted' AND COALESCE(content_due_at, delivered_at + $1 * INTERVAL '1 day') <= NOW())::int AS posted,
      AVG(EXTRACT(EPOCH FROM (posted_at - delivered_at))/86400) FILTER (WHERE posted_at IS NOT NULL AND delivered_at IS NOT NULL) AS avg_days_to_post,
      AVG(EXTRACT(EPOCH FROM (delivered_at - shipped_at))/86400) FILTER (WHERE delivered_at IS NOT NULL AND shipped_at IS NOT NULL) AS avg_days_ship
      FROM samples`, [sla]),
    query(`SELECT s.id, s.content_due_at, s.product, c.id AS creator_id, c.name, c.phone, c.handle
           FROM samples s JOIN creators c ON c.id=s.creator_id WHERE s.status='overdue' ORDER BY s.content_due_at LIMIT 8`),
    query(`SELECT s.id, s.content_due_at, s.product, c.id AS creator_id, c.name, c.handle
           FROM samples s JOIN creators c ON c.id=s.creator_id
           WHERE s.status='delivered' AND s.content_due_at < NOW() + INTERVAL '3 days' ORDER BY s.content_due_at LIMIT 8`),
    query(`SELECT c.id, c.name, c.handle, c.status, v.gmv, v.views,
             (SELECT COALESCE(SUM(cost),0) FROM samples s WHERE s.creator_id=c.id AND s.status IN ${SHIPPED}) AS spend
           FROM creators c
           JOIN (SELECT creator_id, SUM(gmv) AS gmv, SUM(views) AS views FROM videos WHERE status<>'rejected' GROUP BY creator_id) v ON v.creator_id=c.id
           WHERE v.gmv>0 ORDER BY v.gmv DESC LIMIT 6`),
    query(`SELECT e.*, c.name AS creator_name FROM events e LEFT JOIN creators c ON c.id=e.creator_id
           WHERE e.type<>'tick' ORDER BY e.created_at DESC LIMIT 14`),
    query(`SELECT to_char(d, 'DD/MM') AS day,
             (SELECT COUNT(*)::int FROM creators c WHERE ${vnDate('c.applied_at')} = d::date AND c.status<>'prospect') AS applied,
             (SELECT COUNT(*)::int FROM videos v WHERE ${vnDate('v.created_at')} = d::date AND v.status<>'rejected') AS videos
           FROM generate_series(${VN_TODAY} - 13, ${VN_TODAY}, INTERVAL '1 day') d ORDER BY d`),
    query(`SELECT id, name, handle, followers, score, screen_reason, applied_at FROM creators
           WHERE status IN ('applied','pending') ORDER BY score DESC NULLS LAST LIMIT 6`),
  ]);
  const [deals, fb] = await Promise.all([
    query(`SELECT
      COUNT(*) FILTER (WHERE status IN ('offered','countered'))::int AS open,
      COUNT(*) FILTER (WHERE status='booked')::int AS booked,
      COALESCE(SUM(fee) FILTER (WHERE status IN ('booked','delivered','completed')),0)::bigint AS committed,
      (SELECT COALESCE(SUM(gross),0)::bigint FROM payouts WHERE status='paid') AS paid,
      (SELECT COALESCE(SUM(gross),0)::bigint FROM payouts WHERE status='due' AND due_at<=NOW()) AS due_payouts,
      COUNT(*) FILTER (WHERE status IN ('booked','delivered','completed'))::int AS won,
      COUNT(*) FILTER (WHERE status IN ('booked','delivered','completed','declined','expired'))::int AS decided
      FROM deals`).catch(() => ({ rows: [null] })),
    query(`SELECT
      (SELECT COUNT(*)::int FROM fb_groups WHERE status<>'banned') AS groups,
      (SELECT COALESCE(SUM(clicks),0)::int FROM fb_posts) AS clicks,
      (SELECT COUNT(*)::int FROM creators c WHERE EXISTS (SELECT 1 FROM fb_posts p WHERE p.code=c.acq_code)) AS signups,
      (SELECT COUNT(*)::int FROM creators c WHERE EXISTS (SELECT 1 FROM fb_posts p WHERE p.code=c.acq_code)
         AND EXISTS (SELECT 1 FROM videos v WHERE v.creator_id=c.id AND v.status<>'rejected')) AS activated`).catch(() => ({ rows: [null] })),
  ]);
  const d = deals.rows[0];
  return {
    deals: d ? {
      open: d.open, booked: d.booked, committed: Number(d.committed), paid: Number(d.paid), due_payouts: Number(d.due_payouts),
      accept_rate: d.decided ? Math.round((d.won / d.decided) * 1000) / 10 : null,
    } : null,
    fb: fb.rows[0],
    funnel: funnel.rows[0], kpi: kpi.rows[0], perf: perf.rows[0],
    overdue: overdue.rows, due_soon: dueSoon.rows, top: top.rows,
    events: events.rows, trend: trend.rows, pending: pending.rows,
  };
}

export default route({ GET: overview }, { admin: true });
