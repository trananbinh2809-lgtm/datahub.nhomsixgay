# Quy tắc làm việc với dự án DATAHUB

## Skill dùng trong dự án (thư mục `skills/`)

Lấy từ `D:\AI-SEE\antigravity-skills\skills` ngày 18/12/2026:

- Giao diện: `ui-ux-designer`, `ui-visual-validator`, `tailwind-design-system`
- Phân tích thiết kế hệ thống: `architecture-patterns`, `backend-architect`, `database-architect`
- Bảo mật và xác thực: `auth-implementation-patterns`, `security-auditor`
- Dữ liệu: `postgresql`, `sql-pro`
- Code: `typescript-pro`

Khi làm việc theo mảng nào, đọc `SKILL.md` của skill tương ứng trước.

## Ưu tiên số một: giao diện gọn, chuyên chú

- **Không** thêm dòng mô tả nhỏ dưới tiêu đề H1 hay dưới tiêu đề màn hình. Tiêu đề đứng một mình, nội dung chính hiện ngay bên dưới.
- Không thêm chữ trang trí, khẩu hiệu, đoạn giải thích thừa trong giao diện. Chữ trong giao diện chỉ gồm: tiêu đề, nhãn, nút bấm, dữ liệu thật và thông báo lỗi rõ ràng.
- Tối ưu giao diện trước: bố cục rõ, khoảng cách đều, chữ dễ đọc, thao tác ít bước.

## Kiến trúc và bảo mật (quyết định của Thắng, 18/12/2026)

- **Xóa sạch SQLite**, chuyển hẳn sang **PostgreSQL 14**, không giữ đường dự phòng SQLite.
- Xác thực bằng **JWT** ký HS256; không lưu token trong localStorage.
- Phân quyền kiểm tra phía máy chủ theo vai trò `admin / leader / member / lecturer` và theo nhóm.
- Kế hoạch chi tiết: xem `KE-HOACH-NANG-CAP.md`.
