import { tx } from '../../../lib/db';
import { route, bad, notFound, toId, toInt, MAX_INT, MAX_MONEY } from '../../../lib/http';
import { rollupCreator, snapshotVideo } from '../../../lib/automation';
import { getRules } from '../../../lib/settings';
import { logEvent } from '../../../lib/events';
import { VIDEO_STATUS } from '../../../lib/constants';

async function update(req) {
  const id = toId(req.query.id);
  const b = req.body || {};
  const rules = await getRules();
  return tx(async db => {
    const sets = []; const p = [];
    const put = (col, v) => { p.push(v); sets.push(`${col}=$${p.length}`); };
    if (b.status !== undefined) {
      if (!VIDEO_STATUS[b.status]) bad('Status không hợp lệ.');
      put('status', b.status);
    }
    for (const k of ['views', 'likes', 'orders', 'gmv']) if (b[k] !== undefined) put(k, Math.max(0, toInt(b[k], 0, k === 'gmv' ? MAX_MONEY : MAX_INT)));
    if (!sets.length) bad('Không có gì để cập nhật.');
    const old = (await db.query('SELECT gmv, status FROM videos WHERE id=$1 FOR UPDATE', [id])).rows[0];
    p.push(id);
    const r = await db.query(`UPDATE videos SET ${sets.join(',')}, updated_at=NOW() WHERE id=$${p.length} RETURNING *`, p);
    if (!r.rows.length) notFound();
    const v = r.rows[0];
    if (['views', 'orders', 'gmv'].some(k => b[k] !== undefined)) await snapshotVideo(db, id);
    if (b.status) await logEvent(db, { type: `video_${b.status}`, creator_id: v.creator_id, video_id: id, actor: 'admin', message: `Video → ${VIDEO_STATUS[b.status].l}` });
    await rollupCreator(db, v.creator_id, rules, { gmvRemoved: old.status !== 'rejected' && Number(old.gmv) > 0 });
    return { video: v };
  });
}

async function remove(req) {
  const id = toId(req.query.id);
  const rules = await getRules();
  await tx(async db => {
    const v = (await db.query('DELETE FROM videos WHERE id=$1 RETURNING creator_id, gmv, status', [id])).rows[0];
    if (v?.creator_id) await rollupCreator(db, v.creator_id, rules, { gmvRemoved: v.status !== 'rejected' && Number(v.gmv) > 0 });
  });
  return { success: true };
}

export default route({ PATCH: update, DELETE: remove }, { admin: true });
