// Đếm bước phễu đăng ký từ landing (ẩn danh). Chỉ nhận giá trị trong danh sách cho phép.
import { route, bad } from '../../../lib/http';
import { rateLimit } from '../../../lib/rateLimit';
import { bumpFunnel } from '../../../lib/funnelStore';
import { CLIENT_STEPS, SOURCES } from '../../../lib/funnel';

async function track(req) {
  const { step, cast, source } = req.body || {};
  if (!CLIENT_STEPS.includes(step)) bad('Bước không hợp lệ.');
  await rateLimit(req, 'track', 120, 600);
  await bumpFunnel(step, ['free', 'paid'].includes(cast) ? cast : '', Object.hasOwn(SOURCES, source) ? source : 'direct');
  return { ok: true };
}

export default route({ POST: track });
