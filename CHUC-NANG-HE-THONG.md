# Chức năng hệ thống DATAHUB — mô hình Lớp → Nhóm → Dự án

Tài liệu đề xuất để Thắng duyệt (18/12/2026). Phần cơ sở dữ liệu đã dựng trong `server/schema.sql` ngày 18/12/2026 (xem mục 8); API/giao diện theo mô hình này chưa làm.

## 0. Đề xuất của Thắng (18/12/2026) — cấp tài khoản từ trên xuống

- **Admin là quyền cao nhất:** tạo khóa học/khóa đào tạo, tạo tài khoản giảng viên. Chỉ giảng viên của trường, được admin cấp tài khoản, mới dùng được phần mềm. Không tự đăng ký tài khoản giảng viên.
- **Giảng viên** đăng nhập bằng tài khoản admin cấp, vào tạo lớp học của mình.
- **Sinh viên** đăng nhập bằng **mã sinh viên** (bỏ qua Gmail). Tài khoản giảng viên/sinh viên do admin tạo trực tiếp và tự đặt mật khẩu ban đầu (form tạo tài khoản, hoặc cột mật khẩu khi nhập Excel hàng loạt); bắt buộc đổi khi đăng nhập lần đầu kèm mã Gmail. Không còn mật khẩu mặc định dùng chung.
- Giảng viên tạo lớp xong thì **thêm trưởng nhóm vào lớp/dự án** của mình.
- **Trưởng nhóm** thêm các thành viên của nhóm mình vào nhóm dự án.
- **Nhắn tin theo dự án (1–N và N–1), real-time bằng WebSocket (Socket.IO):** giảng viên xem tiến độ dự án, nhắn ngay trong dự án đó; tin của giảng viên gửi tới **toàn bộ thành viên nhóm** đều nhận được tức thì (1–N). Khi sinh viên nhắn lại, **chỉ giảng viên nhận được** tức thì (N–1, sinh viên không thấy tin của nhau trong kênh này). Kết nối socket xác thực bằng JWT, vào phòng theo dự án/nhóm, kiểm tra quyền phía máy chủ trước khi cho nhận/gửi tin.

## 1. Vấn đề hiện tại

- Phần **tải tệp và tạo phiên bản mới** đang đứng rời: người dùng vào màn hình Upload, chọn dự án/công việc từ danh sách, rồi mới tải. Với hệ thống quản lý theo nhóm, luồng này chưa hợp lý: tệp thuộc về một nhóm, một dự án, một công việc cụ thể, nhưng giao diện lại bắt người dùng tự ghép ngữ cảnh.
- Hệ thống chưa có khái niệm **lớp học**. Giảng viên hiện chỉ là một thành viên trong từng nhóm, không có nơi quản lý lớp của mình, không xem tổng thể các nhóm trong lớp được.
- Giảng viên cần xem **trạng thái/tiến độ theo phần trăm** của từng nhóm, không cần điểm chi tiết.

## 2. Mô hình tổng thể

```text
Lớp học (giảng viên tạo và quản lý)
└── Nhóm (nhiều nhóm trong một lớp)
    ├── Thành viên nhóm (trưởng nhóm, thành viên)
    └── Dự án
        ├── Công việc (giao cho thành viên, tiến độ %)
        └── Tài liệu của nhóm
            └── Phiên bản (v1, v2, v3... bản chính thức)
```

- **Lớp học** là đơn vị quản lý cao nhất của giảng viên: một môn học, một học kỳ, một giảng viên phụ trách.
- **Nhóm** thuộc về một lớp. Sinh viên vào lớp trước, rồi mới vào nhóm trong lớp đó.
- **Dự án, công việc, tài liệu** giữ nguyên như hiện tại, nhưng luôn nằm trong ngữ cảnh Nhóm → Dự án.
- Tiến độ nhóm tính bằng phần trăm: trung bình tiến độ công việc, tỉ lệ công việc đã duyệt, tỉ lệ nộp đúng hạn. Giảng viên chỉ xem phần trăm và trạng thái, không chấm điểm chi tiết trong hệ thống.

## 3. Chức năng theo vai trò

### Giảng viên (lecturer)

1. **Tạo lớp của mình** — việc đầu tiên khi đăng nhập: tên lớp, mã môn học, học kỳ, mã mời tham gia lớp.
2. Xem danh sách lớp của mình; mỗi lớp hiện số nhóm, số sinh viên, tiến độ trung bình (%).
3. Trong một lớp: xem tất cả các nhóm với **phần trăm tiến độ** từng nhóm (tiến độ công việc, tỉ lệ đã duyệt, số việc quá hạn), bấm vào nhóm để xem chi tiết chỉ đọc.
4. Xem hoạt động gần đây của lớp/nhóm (ai nộp gì, lúc nào).
5. Xem tài liệu và phiên bản của nhóm, tải về; không sửa, không tải lên thay sinh viên.
6. Quản lý thành viên lớp: duyệt sinh viên vào lớp bằng mã mời, loại khỏi lớp, chuyển sinh viên giữa các nhóm khi cần.
7. Tạo nhóm trong lớp hoặc để sinh viên tự tạo nhóm rồi duyệt.

### Trưởng nhóm (leader)

1. Vào lớp bằng mã mời, tạo nhóm trong lớp (nếu giảng viên cho phép) hoặc được giảng viên xếp nhóm.
2. Mời/xếp thành viên trong lớp vào nhóm của mình.
3. Tạo dự án, giao công việc, duyệt công việc của thành viên.
4. Tải tài liệu và tạo phiên bản mới **ngay trong dự án/công việc** (xem mục 4).
5. Xem tiến độ phần trăm của nhóm và đóng góp từng thành viên.

### Thành viên (member)

1. Vào lớp bằng mã mời, vào nhóm theo phân công.
2. Xem công việc được giao, cập nhật tiến độ %, nộp bài kèm tệp ngay trong công việc.
3. Tải phiên bản mới cho tài liệu của nhóm trong ngữ cảnh dự án.
4. Bình luận trong công việc, xem hoạt động của nhóm.

### Quản trị (admin)

1. Quản lý tài khoản và vai trò toàn hệ thống.
2. Xem tất cả lớp/nhóm khi cần hỗ trợ.
3. Cấu hình chính sách tải tệp (dung lượng, định dạng).

## 4. Luồng tải tệp / phiên bản mới (đề xuất sửa)

Nguyên tắc: **không có màn hình tải tệp đứng rời**. Tệp luôn được tải trong ngữ cảnh đã chọn sẵn:

1. **Từ công việc:** mở công việc → nút "Nộp tệp" → tệp tự gắn với công việc, dự án, nhóm đó. Nộp xong, trạng thái công việc chuyển sang "đã nộp" như hiện tại.
2. **Từ dự án:** mở dự án → tab Tài liệu → nút "Tải tài liệu mới" → tạo tài liệu thuộc dự án/nhóm đó.
3. **Tạo phiên bản mới:** mở tài liệu → nút "Tải phiên bản mới" → hệ thống tự biết đây là v(n+1) của tài liệu nào, của nhóm nào; người dùng chỉ chọn tệp và ghi chú cập nhật.
4. Màn hình Upload hiện tại bỏ đi, hoặc giữ làm lối tắt nhưng bắt buộc chọn Lớp → Nhóm → Dự án theo thứ tự và chỉ hiện nhóm người dùng thuộc về.
5. Kho tài liệu (Repository) lọc theo Lớp → Nhóm → Dự án; giảng viên xem theo lớp của mình.

## 5. Bảng cơ sở dữ liệu cần thêm / sửa

Hiện có: `users`, `groups`, `group_members`, `projects`, `project_members`, `tasks`, `task_comments`, `file_assets`, `file_versions`, `activity_logs`, `refresh_tokens`, `system_settings`.

Cần thêm:

```sql
CREATE TABLE classes (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL,               -- ví dụ: CNTT K11A1
  course_code TEXT DEFAULT '',      -- mã môn học
  semester TEXT DEFAULT '',         -- học kỳ
  lecturer_id INTEGER NOT NULL REFERENCES users(id),
  invite_code TEXT NOT NULL UNIQUE, -- mã mời sinh viên vào lớp
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE class_members (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(class_id, user_id)
);
```

Cần sửa:

- `groups` thêm cột `class_id INTEGER REFERENCES classes(id)`: mỗi nhóm thuộc một lớp. Nhóm cũ chưa có lớp để `NULL`, giảng viên gán vào lớp sau.
- Quyền truy cập đổi theo chuỗi: giảng viên xem được mọi nhóm thuộc lớp của mình; sinh viên chỉ xem nhóm mình thuộc về; thành viên lớp nhưng khác nhóm không xem được tài liệu nhóm khác.
- Tiến độ phần trăm tính từ `tasks.progress_percent` và trạng thái, không cần bảng điểm riêng. Nếu sau này cần lưu lịch sử tiến độ theo tuần cho biểu đồ, thêm bảng `group_progress_snapshots (group_id, percent, recorded_at)`.

## 6. Màn hình cần có

1. **Lớp của tôi** (giảng viên): danh sách lớp, nút tạo lớp, mỗi lớp hiện % tiến độ trung bình.
2. **Chi tiết lớp**: bảng các nhóm với % tiến độ, số việc quá hạn, hoạt động gần đây; danh sách sinh viên trong lớp.
3. **Nhóm** (sinh viên): dự án, công việc, tài liệu của nhóm mình; % tiến độ nhóm.
4. **Dự án**: công việc + tab Tài liệu, tải tệp ngay tại đây.
5. **Công việc**: nộp tệp, bình luận, tiến độ %.
6. **Tài liệu**: các phiên bản, nút tải phiên bản mới, đánh dấu bản chính thức.
7. Bỏ màn hình Upload đứng rời; bỏ dòng mô tả nhỏ dưới tiêu đề theo quy tắc giao diện đã chốt.

## 7. Thứ tự triển khai đề xuất

1. Thêm bảng `classes`, `class_members`, cột `groups.class_id` (migration PostgreSQL).
2. API + màn hình giảng viên tạo lớp, sinh viên vào lớp bằng mã mời.
3. Phân quyền theo lớp: giảng viên xem nhóm trong lớp của mình (chỉ đọc, % tiến độ).
4. Màn hình chi tiết lớp với % tiến độ từng nhóm.
5. Sửa luồng tải tệp: nộp từ công việc, tải từ dự án, phiên bản mới từ tài liệu; bỏ Upload rời.
6. Kiểm tra phân quyền: sinh viên nhóm này không xem được nhóm khác cùng lớp; giảng viên lớp khác không xem được lớp này.

## 8. Schema đã dựng (18/12/2026, `server/schema.sql`)

Giữ nguyên 12 bảng cũ (`users`, `groups`, `group_members`, `projects`, `project_members`, `tasks`, `task_comments`, `file_assets`, `file_versions`, `activity_logs`, `refresh_tokens`, `system_settings`). Mọi bổ sung idempotent (`IF NOT EXISTS`), chạy lại khi khởi động không lỗi, không xóa dữ liệu cũ.

Bảng mới:

- `courses` — khóa học/khóa đào tạo do admin tạo: `code` (duy nhất khi có giá trị, không phân biệt hoa/thường), `name`, `description`, `created_by`, `is_active`.
- `classes` — lớp học do giảng viên tạo: `course_id` (NULL được), `lecturer_id`, `name`, `course_code`, `semester`, `invite_code` (duy nhất khi có giá trị), `is_active`.
- `class_members` — sinh viên trong lớp: `member_role` (`student`/`leader`), `status` (`active`/`pending`/`removed`), `added_by` ghi ai thêm (giảng viên thêm trưởng nhóm).
- `messages` — nhắn tin theo dự án 1–N/N–1: `project_id`, `sender_id`, `sender_role` (vai trò lúc gửi), `audience` (`group`/`lecturer`), `body`. Ràng buộc CHECK ép đúng mô hình: giảng viên/admin chỉ gửi `group` (cả nhóm nhận), sinh viên chỉ gửi `lecturer` (chỉ giảng viên nhận).
- `message_reads` — đã đọc theo từng người nhận, cho huy hiệu tin chưa đọc real-time.

Cột mới:

- `users.must_change_password` — tài khoản cấp mặc định phải đổi mật khẩu lần đầu.
- `users.created_by` — ai cấp tài khoản (admin cấp giảng viên/sinh viên).
- `users.updated_at`, `groups.updated_at`.
- `groups.class_id` — nhóm thuộc lớp, NULL với nhóm cũ.
- Chỉ mục duy nhất từng phần trên `lower(users.student_code)`: mã sinh viên duy nhất khi có giá trị để đăng nhập bằng mã sinh viên; tài khoản không có mã sinh viên vẫn tạo được.

View mới:

- `group_progress` — tiến độ phần trăm theo nhóm cho giảng viên: `progress_percent` (trung bình tiến độ công việc), `approved_percent` (tỉ lệ đã duyệt), `overdue_count`, kèm `class_id` để lọc theo lớp.

Quy tắc phân quyền API phải áp dụng trên schema này:

- Chỉ admin tạo `courses` và tài khoản giảng viên; không tự đăng ký giảng viên. Tài khoản sinh viên admin cấp hàng loạt theo mã sinh viên, `must_change_password = 1`.
- Giảng viên chỉ tạo/quản lý lớp của mình (`classes.lecturer_id` = chính mình), thêm trưởng nhóm vào lớp; trưởng nhóm thêm thành viên vào nhóm qua `group_members`.
- Sinh viên chỉ xem lớp/nhóm mình thuộc về; giảng viên xem mọi nhóm thuộc lớp của mình theo phần trăm tiến độ.
- Tin nhắn: giảng viên/admin thấy mọi tin của dự án; thành viên chỉ thấy tin `audience='group'` và tin của chính mình. Socket.IO xác thực JWT và kiểm tra quyền dự án trước khi vào phòng/nhận tin.

Chưa làm: API và giao diện cho khóa/lớp/nhắn tin, đăng nhập bằng mã sinh viên, cấp tài khoản hàng loạt. Chưa chạy schema trên PostgreSQL thật trên máy Thắng.


## 9. Cập nhật 18/12/2026 — điểm, xuất dữ liệu, thông báo, tìm kiếm

- Trưởng nhóm chia nhiệm vụ với mã nhiệm vụ + mã sinh viên phụ trách + trọng số % (tổng 100%/dự án), đánh giá phần trăm kèm lý do và lịch sử; điểm cá nhân/nhóm quy thang 10 làm tròn 1 chữ số. Giảng viên xem bảng điểm lớp/nhóm chỉ đọc, không chốt điểm (can thiệp mặc định tắt), khiếu nại qua tin nhắn 1–N/N–1.
- Nộp trễ mặc định vẫn nộp được, đánh dấu trễ theo phút, không tự trừ điểm.
- Xuất bảng điểm Excel theo nhóm/lớp; đồng bộ Google Sheets một nút bấm qua OAuth một lần, một chiều hệ thống → Sheets, không dán link (cần cấu hình Google OAuth trong `.env` + Thắng bấm đồng ý cấp quyền).
- Tìm kiếm toàn cục trong phạm vi được phép, thông báo trong hệ thống (giao việc/nộp bài/đánh giá/tin nhắn/sắp hạn), biểu đồ tiến độ theo ngày, xuất PDF tiến độ, dark mode, nhật ký quản trị + thống kê cho admin.
- SMTP mã đổi mật khẩu lần đầu: kiểm tra trạng thái/kết nối ở màn Nhật ký quản trị; thiếu Gmail App Password (`SMTP_PASS`) trong `.env` thì mã không gửi được.
