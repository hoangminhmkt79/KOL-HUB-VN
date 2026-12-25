import { useEffect, useState } from 'react';
import { api, useLoad, downloadCsv, vnd, Badge } from '../ui';
import { fmtMoney, fmtNum } from '../../lib/constants';
import { METRICS, parseAmount, monthRange, vnToday, isDate } from '../../lib/forecast';

const show = (m, v) => (v === null || v === undefined ? '—' : m.money ? `${fmtMoney(v)}đ` : fmtNum(v));
const full = (m, v) => (v === null || v === undefined ? undefined : m.money ? vnd(v) : fmtNum(v));
const pct = x => (x === null || x === undefined ? '—' : `${Math.round(x * 1000) / 10}%`);
const times = x => (x === null || x === undefined ? '—' : `${x.toFixed(1)}x`);
const dmy = s => s.split('-').reverse().join('/');
const blank = () => ({ ...Object.fromEntries(METRICS.map(m => [m.k, ''])), note: '' });
const toForm = f => ({ ...Object.fromEntries(METRICS.map(m => [m.k, f?.[m.k] === null || f?.[m.k] === undefined ? '' : f[m.k].toLocaleString('vi-VN')])), note: f?.note || '' });
const FUNNEL = ['Đã gửi mẫu', 'Đã nhận', 'Đã đăng video', 'Video có đơn'];

export default function Forecast({ toast }) {
  const [mode, setMode] = useState('month');
  const [month, setMonth] = useState(() => vnToday().slice(0, 7));
  const [range, setRange] = useState(() => monthRange(vnToday().slice(0, 7)));
  const [campaignId, setCampaignId] = useState('');
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);

  const period = mode === 'month' ? (/^\d{4}-\d{2}$/.test(month) ? monthRange(month) : null) : (isDate(range.start) && isDate(range.end) && range.end >= range.start ? range : null);
  const qs = period ? new URLSearchParams({ campaign_id: campaignId, start: period.start, end: period.end }).toString() : '';
  const { data, error, loading, reload } = useLoad(async () => (qs ? { qs, ...(await api(`/api/forecasts?${qs}`)) } : null), [qs]);
  const fresh = !!data && data.qs === qs;
  useEffect(() => { if (data) setForm(toForm(data.forecast)); }, [data]);

  const campaigns = data?.campaigns || [];
  const campName = campaigns.find(c => String(c.id) === campaignId)?.name || 'Toàn bộ';
  const invalid = METRICS.filter(m => Number.isNaN(parseAmount(form[m.k])));

  const pickCampaign = id => {
    setCampaignId(id);
    const c = campaigns.find(x => String(x.id) === id);
    if (mode === 'range' && c?.start_date && c?.end_date) setRange({ start: c.start_date, end: c.end_date });
  };
  const openSaved = s => {
    setCampaignId(s.campaign_id ? String(s.campaign_id) : '');
    const ym = s.period_start.slice(0, 7);
    const m = monthRange(ym);
    if (m.start === s.period_start && m.end === s.period_end) { setMode('month'); setMonth(ym); }
    else { setMode('range'); setRange({ start: s.period_start, end: s.period_end }); }
  };

  const save = async e => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/forecasts', { method: 'POST', body: { ...form, campaign_id: campaignId || null, period_start: period.start, period_end: period.end } });
      toast('Đã lưu target'); await reload();
    } catch (err) { toast(err.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm('Xoá target của kỳ này?')) return;
    try { await api(`/api/forecasts?id=${data.forecast.id}`, { method: 'DELETE' }); toast('Đã xoá target'); reload(); }
    catch (e) { toast(e.message); }
  };
  const copyPrev = () => { setForm(toForm(data.prev)); toast('Đã chép target tháng trước — bấm Lưu để áp dụng'); };
  const exportCsv = () => {
    const r2 = x => (x === null || x === undefined ? '' : Math.round(x * 100) / 100);
    downloadCsv(`forecast_${data.scope.start}_${data.scope.end}_${campaignId || 'all'}.csv`,
      ['Phạm vi', 'Từ ngày', 'Đến ngày', 'Chỉ số', 'Target', 'Thực tế', '% đạt', 'Nhịp', 'Dự phóng cuối kỳ', 'Cần / ngày', 'Trạng thái'],
      data.rows.map(r => [campName, data.scope.start, data.scope.end, r.l, r.target ?? '', r.actual, r2(r.pct === null ? null : r.pct * 100), r2(r.pace === null ? null : r.pace * 100), r.projection ?? '', r.needed === null ? '' : Math.ceil(r.needed), r.status]));
  };

  const clock = data?.clock;
  const econ = data?.econ;
  const plan = data?.planned;

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-head">
        <div>
          <h1 className="section-title">Forecast</h1>
          <div className="small muted">Đặt target theo tháng / chiến dịch, so với thực tế (giờ Việt Nam)</div>
        </div>
        <button className="btn" onClick={exportCsv} disabled={!fresh}>⇩ Xuất CSV</button>
      </div>

      <div className="card">
        <div className="fc-filters">
          <div>
            <label className="label">Kỳ</label>
            <div className="tabs">
              <button type="button" className={`tab${mode === 'month' ? ' on' : ''}`} onClick={() => setMode('month')}>Theo tháng</button>
              <button type="button" className={`tab${mode === 'range' ? ' on' : ''}`} onClick={() => { if (period) setRange(period); setMode('range'); }}>Khoảng ngày</button>
            </div>
          </div>
          {mode === 'month' ? (
            <label><span className="label">Tháng</span><input className="input" type="month" value={month} onChange={e => setMonth(e.target.value)} /></label>
          ) : (
            <>
              <label><span className="label">Từ ngày</span><input className="input" type="date" value={range.start} onChange={e => setRange(r => ({ ...r, start: e.target.value }))} /></label>
              <label><span className="label">Đến ngày</span><input className="input" type="date" value={range.end} onChange={e => setRange(r => ({ ...r, end: e.target.value }))} /></label>
            </>
          )}
          <label><span className="label">Chiến dịch</span>
            <select className="select" value={campaignId} onChange={e => pickCampaign(e.target.value)}>
              <option value="">Toàn bộ (mọi chiến dịch)</option>
              {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </div>
        {data?.saved?.length > 0 && (
          <div className="row wrap" style={{ gap: 6, marginTop: 12 }}>
            <span className="xs muted bold">Đã lưu:</span>
            {data.saved.slice(0, 8).map(s => (
              <button key={s.id} type="button" className={`chip${data.forecast?.id === s.id ? ' on' : ''}`} onClick={() => openSaved(s)}>
                {s.campaign_name || 'Toàn bộ'} · {dmy(s.period_start).slice(0, 5)}–{dmy(s.period_end)}
              </button>
            ))}
          </div>
        )}
      </div>

      {!period && <div className="alert alert-error">⚠ Khoảng thời gian không hợp lệ.</div>}
      {error && <div className="alert alert-error">⚠ {error}</div>}
      {loading && !fresh && period && !error && <div className="empty">Đang tải…</div>}

      {fresh && !error && (
        <>
          <form className="card" onSubmit={save}>
            <div className="card-title">Target · {campName} · {dmy(data.scope.start)} → {dmy(data.scope.end)}
              <span className="xs muted">Để trống = không đặt target. Gõ được “500tr”, “1,2 tỷ”</span>
            </div>
            <div className="fc-inputs">
              {METRICS.map(m => {
                const v = parseAmount(form[m.k]);
                return (
                  <label key={m.k}>
                    <span className="label">{m.l}</span>
                    <input className={`input${Number.isNaN(v) ? ' invalid' : ''}`} inputMode="text" value={form[m.k]} placeholder="—" onChange={e => setForm(f => ({ ...f, [m.k]: e.target.value }))} />
                    <span className="hint">{Number.isNaN(v) ? 'Không đọc được số' : v === null ? ' ' : m.money ? vnd(v) : fmtNum(v)}</span>
                  </label>
                );
              })}
            </div>
            <label style={{ display: 'block', marginTop: 8 }}><span className="label">Ghi chú</span><input className="input" maxLength={500} value={form.note} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} /></label>
            <div className="row wrap" style={{ marginTop: 12 }}>
              <button className="btn btn-primary" disabled={busy || invalid.length > 0}>{busy ? 'Đang lưu…' : 'Lưu target'}</button>
              <button type="button" className="btn" onClick={copyPrev} disabled={!data.prev} title={data.prev ? '' : 'Tháng trước chưa có target cho phạm vi này'}>Chép từ tháng trước</button>
              {data.forecast && <button type="button" className="btn btn-danger" onClick={remove}>Xoá target</button>}
            </div>
          </form>

          {data.diagnostics.length > 0 && (
            <div className="card">
              <div className="card-title">Chẩn đoán</div>
              <div className="stack" style={{ gap: 8 }}>
                {data.diagnostics.map(d => (
                  <div key={d.title} className="feed-item">
                    <span className="feed-dot" style={{ background: `var(--${d.tone})` }} />
                    <div className="grow"><div className="bold">{d.title}</div><div className="muted">{d.text}</div></div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-title">Forecast vs Thực tế
              <span className="xs muted">{clock.e === 0 ? 'Chưa bắt đầu' : clock.ended ? 'Kỳ đã kết thúc' : `Ngày ${clock.e}/${clock.T}`}{clock.e > 0 && clock.e < 3 && clock.e < clock.T ? ' · dự phóng hiện từ ngày thứ 3' : ''}</span>
            </div>
            <div className="table-wrap">
              <table className="table fc-table">
                <thead><tr>{['Chỉ số', 'Target', 'Thực tế', '% đạt', 'Nhịp', 'Dự phóng cuối kỳ', 'Cần / ngày'].map(h => <th key={h}>{h}</th>)}</tr></thead>
                <tbody>
                  {data.rows.map(r => (
                    <tr key={r.k}>
                      <td className="bold">{r.l}</td>
                      <td data-label="Target" title={full(r, r.target)}>{show(r, r.target)}</td>
                      <td data-label="Thực tế" className="bold" title={full(r, r.actual)}>{show(r, r.actual)}</td>
                      <td data-label="% đạt">
                        {pct(r.pct)}
                        {r.pct !== null && <div className="progress"><span style={{ width: `${Math.min(100, r.pct * 100)}%`, background: `var(--${r.tone === 'slate' ? 'brand' : r.tone})` }} /></div>}
                      </td>
                      <td data-label="Nhịp"><Badge tone={r.tone} dot>{r.status}{r.pace !== null ? ` · ${Math.round(r.pace * 100)}%` : ''}</Badge></td>
                      <td data-label="Dự phóng" title={full(r, r.projection)}>{show(r, r.projection)}</td>
                      <td data-label={r.cost ? 'Còn được chi / ngày' : 'Cần / ngày'}>{r.needed === null ? '—' : show(r, Math.ceil(r.needed))}{r.cost && r.needed !== null ? <span className="xs muted"> tối đa</span> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="hint">Views, đơn và GMV là số liệu cộng dồn trọn đời (lần cập nhật gần nhất) của các video nộp trong kỳ, không phải GMV phát sinh trong kỳ. Mẫu tính theo ngày gửi, phí theo ngày chốt deal, hoa hồng = GMV × % của deal (hoặc chiến dịch).</div>
          </div>

          <div className="grid g2">
            <div className="card">
              <div className="card-title">Hiệu quả chi phí <span className="xs muted">mẫu + phí + hoa hồng ước tính</span></div>
              <div className="fc-econ">
                <span /><b>Thực tế</b><b>Kế hoạch</b><b>Hoà vốn</b>
                <span>CIR</span>
                <span className="bold" style={{ color: econ.cir === null ? undefined : `var(--${econ.cir <= econ.breakeven_cir ? 'green' : 'red'})` }}>{pct(econ.cir)}</span>
                <span>{plan ? pct(plan.cir) : '—'}</span><span>≤ {pct(econ.breakeven_cir)}</span>
                <span>ROAS</span><span className="bold">{times(econ.roas)}</span><span>{plan ? times(plan.roas) : '—'}</span><span>≥ {times(econ.breakeven_roas)}</span>
                <span>Đóng góp</span>
                <span className="bold" style={{ color: `var(--${econ.contribution >= 0 ? 'green' : 'red'})` }}>{fmtSigned(econ.contribution)}</span>
                <span>{plan ? fmtSigned(plan.contribution) : '—'}</span><span>0đ</span>
                <span>Tổng chi</span><span className="bold">{fmtMoney(econ.cost)}đ</span><span>{plan ? `${fmtMoney(plan.cost)}đ` : '—'}</span><span />
              </div>
              {!plan && <div className="hint">Cột kế hoạch cần đủ target GMV, chi phí mẫu, phí booking và hoa hồng (gõ 0 nếu không có).</div>}
              <div className="hint">Biên đóng góp lấy từ quy tắc kinh tế (đã trừ phí sàn, thanh toán, hoàn huỷ).</div>
            </div>

            <div className="card">
              <div className="card-title">Phễu nhóm mẫu gửi trong kỳ <span className="xs muted">% so bước trước</span></div>
              {FUNNEL.map((l, i) => {
                const v = data.funnel[i];
                const prev = i ? data.funnel[i - 1] : 0;
                return (
                  <div key={l} className="funnel-row">
                    <div className="small bold">{l}</div>
                    <div><div className="funnel-bar" style={{ width: `${data.funnel[0] ? (v / data.funnel[0]) * 100 : 0}%`, opacity: 1 - i * 0.15 }} /></div>
                    <div className="tnum small" style={{ textAlign: 'right' }}><b>{fmtNum(v)}</b>{prev ? <span className="muted"> · {Math.round((v / prev) * 100)}%</span> : null}</div>
                  </div>
                );
              })}
              {!data.funnel[0] && <div className="hint">Chưa có mẫu nào được gửi trong kỳ.</div>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function fmtSigned(v) { return `${v < 0 ? '−' : ''}${fmtMoney(Math.abs(v))}đ`; }
