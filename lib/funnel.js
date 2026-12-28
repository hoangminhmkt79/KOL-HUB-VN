// Phễu đăng ký trên landing — dùng chung client + server nên không import gì của server.
export const FIELDS = { name: 'Họ tên', phone: 'SĐT / Zalo', link: 'Link TikTok', followers: 'Follower', fee: 'Booking fee', agree: 'Ô đồng ý' };
export const CLIENT_STEPS = ['view', 'start', 'submit', 'success', 'invalid', 'server_err', ...Object.keys(FIELDS).map(k => `err_${k}`)];
export const SOURCES = { direct: 'Vào trực tiếp', fb: 'Group Facebook', referral: 'Giới thiệu', invite: 'Link mời', utm: 'Link UTM khác' };

// Nguồn khách suy từ query trên URL landing
export function sourceOf({ acq, ref, utm_source } = {}) {
  if (acq) return 'fb';
  if (ref) return 'referral';
  if (utm_source === 'invite') return 'invite';
  return utm_source ? 'utm' : 'direct';
}
