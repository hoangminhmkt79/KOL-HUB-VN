# Backlog
## P1
- [ ] Overview / Campaigns vẫn là GMV luỹ kế; cân nhắc thêm GMV theo kỳ.
- [ ] Lịch sử forecast chạy lại truy vấn cho 6 kỳ mỗi lần mở tab — đo hiệu năng khi nhiều video.
- [ ] Test trên Vercel preview: oEmbed thật, cron, Telegram.
- [ ] Import chạy trong 1 transaction, ~4 truy vấn/video: đo trên Vercel + DB xa, gộp truy vấn nếu chạm timeout.
- [ ] Import mới nhất thiếu cột (vd không có GMV) trên video chưa từng có số vẫn tạo mốc 0 — cần cột nullable trong `video_stats`.
- [ ] Nâng React 19 trước khi lên Next 17 (Next 16 đã báo React 18 deprecated).
## P2
- [ ] Rate limit tin `x-real-ip` — chỉ đúng khi đứng sau proxy (Vercel).
