# Agent workspace

| File | Vai trò |
|---|---|
| `LESSONS.md` | Bài học đã trả giá — đọc trước khi code |
| `BACKLOG.md` | Việc tồn, xếp theo ưu tiên |
| `logs/` | Nhật ký từng phiên |

Loop: đọc lessons/backlog → làm → build + smoke (CI chạy lại trên mỗi PR) → bug mới thành check trong smoke + 1 dòng lesson → ghi log.

## Mẫu log
```
# YYYY-MM-DD — <mục tiêu>
- Đã làm:
- Kiểm chứng (lệnh + kết quả):
- Chưa làm / chưa test:
- Quyết định & lý do:
- Lesson mới:
```
