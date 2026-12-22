# Kế hoạch nâng cấp DATAHUB (bản cập nhật 18/12/2026)

## Quyết định của Thắng

1. **Cơ sở dữ liệu:** xóa sạch SQLite, không sử dụng nữa, tập trung chuyển hẳn qua **PostgreSQL 14**. Không giữ đường dự phòng SQLite.
2. **Xác thực:** JWT (JSON Web Token) ký HS256, xóa hoàn toàn việc lưu trữ ở trình duyệt kiểu localStorage.
3. **Skill agent:** đem các skill từ kho Antigravity (`D:\AI-SEE\antigravity-skills`) vào dự án để làm việc chuyên chú: giao diện, phân tích thiết kế hệ thống, bảo mật, dữ liệu. Đã chép 11 skill vào `D:\datahub\skills\` và ghi quy tắc vào `AGENTS.md`.
4. **Giao diện là ưu tiên số một:** tối ưu giao diện trước; loại bỏ các dòng mô tả nhỏ dưới thẻ H1 / tiêu đề màn hình, không chữ trang trí thừa.

## Hiện trạng đã rà soát (18/12/2026)

- Đã có JWT thật (`server/auth.ts`, `jsonwebtoken`, HS256, hết hạn 12 giờ), phân quyền phía máy chủ 4 vai trò `admin / leader / member / lecturer` theo nhóm.
- Token giữ trong bộ nhớ frontend, không nằm trong localStorage.
- Database hiện là SQLite (`node:sqlite`, `data/teamwork_hub.db`) — sẽ bị xóa theo quyết định trên.
- Điểm yếu: `JWT_SECRET` chưa đặt cố định trong `.env` (restart máy chủ là mất phiên), chưa có refresh token và thu hồi phiên.

## Giai đoạn 1 — Giao diện gọn, chuyên chú (skill: ui-ux-designer, ui-visual-validator, tailwind-design-system) — ĐÃ LÀM 18/12/2026

- Rà soát toàn bộ màn hình: Dashboard, Projects, Tasks, Upload, Repository, Versions, Activities, Members, Admin.
- Xóa mọi dòng mô tả nhỏ dưới tiêu đề H1 / tiêu đề màn hình.
- Chuẩn hóa bố cục, khoảng cách, cỡ chữ; chữ trong giao diện chỉ gồm tiêu đề, nhãn, nút bấm, dữ liệu thật, thông báo lỗi.
- Kiểm tra trực quan từng màn hình sau khi sửa.

## Giai đoạn 2 — Chuẩn hóa JWT (skill: auth-implementation-patterns, security-auditor) — ĐÃ LÀM 18/12/2026 (chờ Thắng tạo .env với JWT_SECRET rồi chạy thử)

- Bắt buộc `JWT_SECRET` dài, ngẫu nhiên trong `.env`; thiếu thì máy chủ dừng và báo lỗi, không tự sinh.
- Access token ngắn hạn (15 phút) giữ trong bộ nhớ; refresh token trong cookie `httpOnly`, `Secure`, `SameSite=Lax`.
- Bảng `refresh_tokens` để thu hồi phiên khi đăng xuất / khóa tài khoản.
- Ghi rõ trong tài liệu: JWT ký bằng HMAC-SHA256.

## Giai đoạn 3 — Xóa SQLite, chuyển PostgreSQL 14 (skill: postgresql, sql-pro, database-architect, backend-architect, architecture-patterns) — ĐÃ LÀM PHẦN CODE 18/12/2026, chờ Thắng cài PostgreSQL 14 + tạo .env để chạy thật

- Cài PostgreSQL 14, tạo database `datahub`, tài khoản riêng cho ứng dụng.
- Thêm thư viện `pg`, lớp truy cập dữ liệu dùng connection pool; `DATABASE_URL` trong `.env`.
- Chuyển toàn bộ SQL: `?` → `$1, $2...`, `AUTOINCREMENT` → `GENERATED ALWAYS AS IDENTITY`, `datetime('now')` → `now()`.
- Script migration tạo bảng + chuyển dữ liệu từ SQLite sang PostgreSQL.
- Sau khi chuyển xong: gỡ `node:sqlite`, xóa `data/teamwork_hub.db`, xóa mọi code đường dự phòng SQLite.
- Đã làm 18/12/2026: thêm `pg` + `@types/pg`; viết lại `server/db.ts` (pool, `query/queryOne/queryAll/queryRun`, thiếu `DATABASE_URL` thì dừng báo lỗi); schema PostgreSQL ở `server/schema.sql` chạy khi khởi động; chuyển toàn bộ truy vấn trong `server.ts`, `server/auth.ts`, `server/seed.ts` sang async/await với `$1, $2...` và `RETURNING id`; seed chỉ khi bảng `users` trống; script một lần `scripts/migrate-sqlite-to-postgres.mjs` chuyển dữ liệu cũ (không xóa file `data/teamwork_hub.db` — việc xóa file chờ Thắng cho phép riêng); `.env.example` thêm `DATABASE_URL`; README cập nhật hướng dẫn cài PostgreSQL 14.

## Giai đoạn 4 — Kiểm tra và nghiệm thu — ĐÃ KIỂM TRA TĨNH 18/12/2026, chờ chạy thật

- Kiểm tra tĩnh đã làm: `node:sqlite` và `prepare(` trong code chạy chính = 0 (chỉ còn trong script migration một lần); không còn `.get/.all/.run` kiểu SQLite; rà soát cú pháp TypeScript không còn lỗi cú pháp; `package.json` scripts giữ nguyên, đã thêm `pg`.
- Chưa kiểm chứng được: chưa chạy app thật, máy Thắng chưa có PostgreSQL 14 và chưa tạo `.env`; chưa test đăng nhập/refresh/đăng xuất, phân quyền 4 vai trò, tải tệp/phiên bản trên PostgreSQL thật.
- Checklist nghiệm thu cho Thắng:
  1. Cài PostgreSQL 14, tạo user + database `datahub` (lệnh trong README).
  2. Tạo `.env` từ `.env.example`: điền `JWT_SECRET` và `DATABASE_URL`.
  3. `npm install` rồi `npm run dev`; mở `GET /api/health` phải trả `{"ok": true, "service": "DATAHUB"}`.
  4. Nếu có dữ liệu cũ: chạy `node --env-file=.env scripts/migrate-sqlite-to-postgres.mjs` trước khi dùng thật.
  5. Đăng nhập tài khoản mẫu 4 vai trò (admin/leader/member/lecturer), tải lại trang vẫn giữ phiên, đăng xuất xong token cũ không dùng được.
  6. Người ngoài nhóm không xem được dữ liệu nhóm; giảng viên chỉ xem, không tải tệp thay sinh viên.
  7. Chạy `npm run lint` và test hiện có (`server/validation.test.ts`, `src/utils/hubLogic.test.ts`).
- Tài liệu chức năng hệ thống theo mô hình Lớp → Nhóm → Dự án: xem `CHUC-NANG-HE-THONG.md` (đề xuất chờ Thắng duyệt, chưa sửa code theo tài liệu).
- Dựng lại cơ sở dữ liệu đầy đủ theo yêu cầu của Thắng — ĐÃ DỰNG SCHEMA 18/12/2026: `server/schema.sql` bổ sung idempotent bảng `courses` (admin tạo khóa), `classes` + `class_members` (giảng viên tạo lớp, thêm trưởng nhóm), `groups.class_id`, `users.must_change_password` + `users.created_by` + chỉ mục duy nhất mã sinh viên để đăng nhập bằng mã sinh viên, `messages` + `message_reads` cho nhắn tin dự án 1–N/N–1 real-time Socket.IO (CHECK ép giảng viên gửi cả nhóm, sinh viên chỉ gửi giảng viên), view `group_progress` xem tiến độ phần trăm theo nhóm/lớp. Chi tiết ở `CHUC-NANG-HE-THONG.md` mục 8. Chưa làm API/giao diện theo mô hình này; chưa chạy trên PostgreSQL thật.

## Giai đoạn 5 — Phân cấp Khoa → Khóa → Lớp học phần → Nhóm — ĐÃ TRIỂN KHAI CODE 18/12/2026, chờ Thắng chạy thật

- Mô hình chốt: admin tạo khoa/khóa (K11, K12...)/tài khoản và phân công giảng viên vào khóa; giảng viên phụ trách tạo lớp học phần trong khóa được phân công, thêm trưởng nhóm; trưởng nhóm tạo group, thêm thành viên. Không lớp hành chính cố định (học tín chỉ), quyền giảng viên gắn theo phân công từng khóa/lớp.
- Đã làm: API + UI tối thiểu (mục Phân cấp), đăng nhập Gmail/mã sinh viên, bỏ đăng ký công khai, đổi mật khẩu lần đầu bằng mã 6 số qua Gmail (SMTP trong `.env`), tạo tài khoản từng người và nhập Excel hai bước xem trước → xác nhận, không ghi đè tài khoản đã đổi mật khẩu. Chi tiết API và nghiệm thu: `SDLC.md` mục 6.3 và giai đoạn phân cấp.
- Chờ Thắng: `npm install` (nodemailer, xlsx), điền SMTP vào `.env`, `npm run dev`, kiểm tra tay các luồng phân cấp. Chưa verify trên PostgreSQL/SMTP thật.
- Sau khi phân cấp xong mới qua đợt giao diện; việc đầu tiên của đợt giao diện là panel đóng/mở ổn định (không nhảy layout, nhớ trạng thái, mobile overlay/drawer) — xem `SDLC.md` mục 5.2.

## Thứ tự thực hiện

1. Giai đoạn 1 (giao diện) — ưu tiên số một theo yêu cầu.
2. Giai đoạn 2 (JWT).
3. Giai đoạn 3 (PostgreSQL 14, xóa SQLite) — khi máy chủ PostgreSQL sẵn sàng.
4. Giai đoạn 4 nghiệm thu trước khi dùng thật.
