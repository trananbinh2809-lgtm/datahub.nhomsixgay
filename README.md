# DATAHUB - Báo cáo kỹ thuật hệ thống quản lý công việc nhóm đồ án

| Hạng mục | Thông tin |
| --- | --- |
| **Tên hệ thống** | DATAHUB - Hệ thống quản lý công việc nhóm đồ án theo lớp học phần |
| **Phiên bản báo cáo** | Cập nhật ngày 21/12/2026 |
| **Mô hình tổ chức** | `Khoa -> Khóa -> Lớp học phần -> Nhóm đồ án -> Dự án -> Nhiệm vụ` |
| **Kiến trúc** | Monolith web một tiến trình Node.js (React 19 + Express 4 + Socket.IO + PostgreSQL) |
| **Cơ sở dữ liệu** | PostgreSQL 14+ (đã loại bỏ hoàn toàn SQLite) |
| **Xác thực & bảo mật** | JWT HS256 (in-memory), Refresh Cookie `httpOnly` xoay vòng (SHA-256), `scrypt` + salt |
| **Giao diện** | Chuẩn LMS tối giản (Đỏ nhấn - Khung Trắng trung tính), responsive desktop/mobile |

Tài liệu này trình bày toàn diện hệ thống **DATAHUB** theo chuẩn một báo cáo kỹ thuật: từ bối cảnh bài toán, mục tiêu, đặc tả yêu cầu chức năng và phi chức năng, phân tích thiết kế bằng sơ đồ **UML 2.5**, kiến trúc phần mềm, thiết kế cơ sở dữ liệu, thuật toán chấm điểm đóng góp công bằng **WebPA**, danh mục API, hướng dẫn cài đặt vận hành đến kết quả kiểm thử thực tế. Chi tiết nghiệp vụ bổ sung xem tại `CHUC-NANG-HE-THONG.md`.

> **Quy ước sơ đồ:** Toàn bộ 6 sơ đồ phân tích và thiết kế trong báo cáo tuân thủ chuẩn **OMG UML 2.5.1** (nền trắng `#FFFFFF`, ký hiệu actor hình người, use case hình bầu dục, mũi tên `<<include>>`/`<<extend>>` đúng chiều, mô hình tuần tự BCE kèm `autonumber` và khung tương tác `alt`/`opt`, hoạt động phân làn Swimlanes với nút bắt đầu/kết thúc chuẩn, biểu đồ lớp có phạm vi truy cập và stereotype, cùng biểu đồ thành phần và triển khai). Tệp nguồn đặt tại `docs/uml/` và ảnh vector đặt tại `docs/images/`.

---

## Mục lục

1. [Giới thiệu và bối cảnh](#1-giới-thiệu-và-bối-cảnh)
2. [Mục tiêu và phạm vi](#2-mục-tiêu-và-phạm-vi)
3. [Yêu cầu chức năng](#3-yêu-cầu-chức-năng)
4. [Yêu cầu phi chức năng và cơ chế bảo mật](#4-yêu-cầu-phi-chức-năng-và-cơ-chế-bảo-mật)
5. [Phân tích và thiết kế hệ thống (UML 2.5)](#5-phân-tích-và-thiết-kế-hệ-thống-uml-25)
6. [Kiến trúc hệ thống](#6-kiến-trúc-hệ-thống)
7. [Thiết kế cơ sở dữ liệu](#7-thiết-kế-cơ-sở-dữ-liệu)
8. [Thuật toán chấm điểm đóng góp công bằng (WebPA) và luồng nghiệp vụ](#8-thuật-toán-chấm-điểm-đóng-góp-công-bằng-webpa-và-luồng-nghiệp-vụ)
9. [Danh mục API chính](#9-danh-mục-api-chính)
10. [Công nghệ sử dụng và quy chuẩn giao diện LMS](#10-công-nghệ-sử-dụng-và-quy-chuẩn-giao-diện-lms)
11. [Cấu trúc thư mục](#11-cấu-trúc-thư-mục)
12. [Yêu cầu môi trường, biến môi trường và cài đặt](#12-yêu-cầu-môi-trường-biến-môi-trường-và-cài-đặt)
13. [Tài khoản và quy trình khởi tạo vận hành](#13-tài-khoản-và-quy-trình-khởi-tạo-vận-hành)
14. [Các lệnh thường dùng và kết quả kiểm thử](#14-các-lệnh-thường-dùng-và-kết-quả-kiểm-thử)
15. [Trạng thái hiện tại và hướng phát triển](#15-trạng-thái-hiện-tại-và-hướng-phát-triển)

---

## 1. Giới thiệu và bối cảnh

Trong thực tế triển khai bài tập lớn và đồ án theo nhóm tại các trường đại học đào tạo theo học chế tín chỉ, quy trình phối hợp giữa giảng viên và sinh viên thường gặp 4 vấn đề lớn:

1. **Phân tán thông tin:** Công việc được giao qua tin nhắn rời rạc, tài liệu nộp nằm ở nhiều kênh khác nhau, khó kiểm soát phiên bản chính thức.
2. **Thiếu minh bạch tiến độ:** Giảng viên không nắm được tỷ lệ hoàn thành, bài nộp trễ và khối lượng thực tế của từng nhóm theo thời gian thực.
3. **Bất công khi chấm điểm nhóm:** Chia đều điểm nhóm dễ gây tình trạng "ăn ké", trong khi cách chia trọng số thủ công cứng nhắc (bắt buộc cộng đúng 100%) thường gây lỗi khi số lượng nhiệm vụ không chẵn hoặc thay đổi giữa chừng.
4. **Hạn chế trong trao đổi 2 chiều:** Sinh viên ngại góp ý hoặc phản hồi công khai trước cả nhóm khi có tranh chấp phân công công việc.

**DATAHUB** giải quyết trực tiếp các vấn đề trên bằng một nền tảng quản trị đồ án nhóm thống nhất, bám sát cấu trúc đào tạo tín chỉ:

```text
Khoa -> Khóa (ví dụ: K11) -> Lớp học phần (theo môn học) -> Nhóm đồ án -> Dự án -> Nhiệm vụ & Tài liệu
```

Hệ thống phục vụ 4 vai trò phân tách rõ ràng: **Quản trị viên (`admin`)**, **Giảng viên (`lecturer`)**, **Trưởng nhóm (`leader`)** và **Thành viên (`member`)**. Tài khoản được cấp từ trên xuống để đảm bảo quản trị học vụ chặt chẽ.

---

## 2. Mục tiêu và phạm vi

### 2.1. Mục tiêu

- Tập trung hóa toàn bộ vòng đời đồ án nhóm: tổ chức lớp - nhóm, phân công nhiệm vụ tự chọn, nộp sản phẩm theo phiên bản có mã băm SHA-256 và theo dõi hạn nộp.
- Cung cấp cơ chế **chấm điểm theo độ đóng góp công bằng (WebPA)** kèm **tự chuẩn hóa trọng số nhiệm vụ**, đảm bảo minh bạch giữa khối lượng nhận, chất lượng hoàn thành và điểm cá nhân.
- Hỗ trợ trao đổi thời gian thực giữa giảng viên và từng nhóm theo mô hình **1-N / N-1** có tính riêng tư cho sinh viên.
- Đảm bảo an toàn thông tin ở mức ứng dụng: không lưu token trong `localStorage`, kiểm soát phân quyền theo vai trò và phạm vi nhóm/lớp ở máy chủ, không lộ thông tin cấu hình hay đường dẫn nội bộ ra giao diện.

### 2.2. Phạm vi

**Trong phạm vi:**

- Quản lý phân cấp `Khoa -> Khóa -> Lớp học phần -> Nhóm` và phân công giảng viên theo khóa.
- Cấp tài khoản (đơn lẻ và nhập Excel hàng loạt), đăng nhập phân tách vai trò, đổi mật khẩu lần đầu qua mã OTP 6 số, quên mật khẩu qua OTP email và đổi mật khẩu khi đã đăng nhập.
- Tạo, tái sử dụng và làm mới mã QR mời vào lớp học phần và nhóm (kèm nhập mã/dán link thủ công và kiểm tra trạng thái đã tham gia).
- Quản lý dự án, nhiệm vụ tự chọn (`claim` / `unclaim`), nộp bài (ghi nhận số phút trễ), duyệt/yêu cầu chỉnh sửa, bình luận nhiệm vụ.
- Kho tài liệu hỗ trợ nhiều phiên bản, so sánh khác biệt (diff) giữa các phiên bản văn bản, đánh dấu bản chính thức (`is_official`), kiểm tra toàn vẹn bằng SHA-256.
- Chấm điểm đóng góp theo thuật toán WebPA (chế độ Mềm 50/50 mặc định và Chặt 100%), tự chuẩn hóa trọng số, chia đều trọng số 100%, nhập điểm gốc nhóm của giảng viên, xuất bảng điểm Excel (`.xlsx`) và báo cáo tiến độ PDF tiếng Việt có dấu đa trang (`.pdf`).
- Nhắn tin realtime 2 chiều `1-N / N-1` qua Socket.IO, thông báo trong ứng dụng, tìm kiếm toàn cục theo phạm vi quyền, nhật ký hoạt động và nhật ký quản trị.

**Ngoài phạm vi:**

- Đăng ký tài khoản tự do công khai hoặc đăng nhập qua mạng xã hội.
- Kiểm tra đạo văn hoặc chấm điểm nội dung bài làm tự động bằng AI.
- Nghiệp vụ đào tạo tổng quát ngoài đồ án nhóm (thời khóa biểu, điểm danh, học phí).

---

## 3. Yêu cầu chức năng

### 3.1. Nhóm tính năng chính

1. **Phân cấp tổ chức học vụ:** Admin quản lý Khoa, Khóa và phân công giảng viên phụ trách từng khóa. Giảng viên tạo lớp học phần trong khóa được phân công, sinh nhanh danh sách `Nhóm 1..N` không trùng lặp. Trưởng nhóm tham gia lớp qua mã/QR, tự nhận làm trưởng nhóm của một nhóm trống rồi mời thành viên vào nhóm.
2. **Quản lý tài khoản và xác thực:** Không mở đăng ký công khai. Giảng viên đăng nhập bằng Gmail được cấp, sinh viên đăng nhập bằng mã sinh viên (`student_code`). Hỗ trợ nhập hàng loạt tài khoản từ Excel (xem trước, kiểm lỗi từng dòng), xuất danh sách Excel, đổi mật khẩu lần đầu và quên mật khẩu bằng OTP 6 số gửi qua SMTP, và đổi mật khẩu trực tiếp trên thanh điều hướng.
3. **Mời tham gia bằng QR và mã mời:** Mã QR của lớp và nhóm được giữ ổn định khi mở lại popup (tránh làm hỏng QR đã phát cho sinh viên), chỉ xoay mã mới khi bấm **Tạo QR mới**. Hỗ trợ sao chép liên kết trên cả HTTPS lẫn HTTP LAN, cảnh báo khi mở QR bằng `localhost`/`127.0.0.1`, và cho phép nhập mã hoặc dán link thủ công.
4. **Quản lý dự án và nhiệm vụ:** Trưởng nhóm tạo dự án, tạo nhiệm vụ gắn mã nhiệm vụ (`NV01`, `NV02`...), trọng số và hạn nộp theo giờ Hà Nội (`+07:00`). Thành viên tự chọn nhiệm vụ chưa có người làm (`claim`) hoặc hủy chọn (`unclaim`) khi chưa nộp. Vòng đời trạng thái: `todo -> in_progress -> submitted -> approved / needs_revision`. Nộp quá hạn vẫn được phép và tự tính `late_minutes`.
5. **Kho tài liệu và quản lý phiên bản:** Hỗ trợ tải tài liệu (Word, Excel, PowerPoint, PDF, ảnh, mã nguồn, văn bản...) theo giới hạn dung lượng và đuôi file cấu hình trong hệ thống. Tự nhóm tài liệu theo tên logic, tăng số phiên bản, lưu mã băm SHA-256, cho phép xem lịch sử, so sánh diff, khôi phục phiên bản cũ và đánh dấu bản chính thức. Đường dẫn lưu trữ trên đĩa máy chủ không bao giờ trả về cho client.
6. **Chấm điểm theo độ đóng góp công bằng:** Gỡ bỏ lỗi khóa chấm điểm khi tổng trọng số dự án khác `100%` nhờ cơ chế tự chuẩn hóa trọng số. Bổ sung sửa trọng số ngay tại Bảng điểm, nút **Chia đều 100%**, tùy chọn **WebPA mềm 50/50** hoặc **WebPA chặt 100%**, ô nhập **Điểm nhóm (GV)** cho giảng viên, hiển thị đủ 100% thành viên nhóm (kể cả thành viên `0%` chưa nhận việc), lưu lịch sử đánh giá, xuất Excel và xuất PDF tiếng Việt có dấu.
7. **Nhắn tin realtime 2 chiều (1-N / N-1):** Giảng viên gửi tin nhắn đến toàn bộ thành viên nhóm (`audience = 'group'`). Sinh viên (trưởng nhóm hoặc thành viên) gửi phản hồi chỉ giảng viên thấy (`audience = 'lecturer'`), tuyệt đối cô lập khỏi các thành viên khác (cả trên dữ liệu truy vấn lẫn sự kiện Socket.IO). Tự đánh dấu đã đọc khi hộp thoại đang mở nhận tin mới và tự tải bù tin nhắn khi kết nối lại.
8. **Xóa dữ liệu an toàn và công cụ phụ trợ:** Hỗ trợ xóa đơn lẻ và xóa hàng loạt kèm hộp thoại xác nhận `ConfirmDialog`, kiểm tra quyền sở hữu và chặn xóa khi còn dữ liệu phụ thuộc; tìm kiếm toàn cục theo quyền, biểu đồ tiến độ theo ngày (`group_progress_snapshots`), thông báo realtime và nhật ký quản trị.

### 3.2. Ma trận phân quyền theo vai trò

| Vai trò | Phạm vi quyền hạn chính | Hạn chế bảo mật |
| --- | --- | --- |
| `admin` | Quản lý Khoa, Khóa, tài khoản giảng viên/sinh viên (lẻ và Excel), phân công giảng viên theo khóa, cấu hình hệ thống, xem nhật ký quản trị. | Không tham gia làm nhiệm vụ hay chấm điểm thay trưởng nhóm; không nhận thông báo thao tác nghiệp vụ nội bộ nhóm. |
| `lecturer` | Tạo lớp học phần thuộc khóa được phân công, sinh nhanh nhóm, tạo QR lớp, xem tiến độ/nhiệm vụ/tài liệu/bảng điểm nhóm trong lớp, nhập Điểm nhóm (GV), đổi chế độ tính điểm, nhắn tin `1-N` với nhóm, xuất Excel/PDF. | Chỉ truy cập lớp và nhóm do mình phụ trách; không tạo/chấm nhiệm vụ thay trưởng nhóm khi chế độ can thiệp tắt. |
| `leader` | Tham gia lớp bằng QR/mã, nhận nhóm, mời/quản lý thành viên nhóm, tạo dự án và nhiệm vụ, chỉnh trọng số / chia đều 100%, duyệt bài và đánh giá `%` hoàn thành nhiệm vụ, đổi chế độ tính điểm, tải tài liệu, nhắn tin `N-1` với giảng viên, xuất bảng điểm nhóm. | Chỉ thao tác trong nhóm mình làm trưởng nhóm; không sửa Điểm nhóm (GV). |
| `member` | Tham gia nhóm bằng QR/mã, tự chọn/hủy chọn nhiệm vụ, cập nhật tiến độ, nộp tệp và nộp bài, xem điểm đóng góp và điểm cá nhân của bản thân (`Điểm của mình`), nhắn tin `N-1` riêng với giảng viên. | Không đánh giá nhiệm vụ, không xuất bảng điểm cả nhóm, không thấy tin nhắn `N-1` của thành viên khác. |

---

## 4. Yêu cầu phi chức năng và cơ chế bảo mật

- **Xác thực & quản lý phiên:**
  - Access token ký **JWT HS256**, thời hạn ngắn (`15 phút`), chỉ lưu trong bộ nhớ JavaScript của phiên trình duyệt, **không lưu `localStorage`**.
  - Refresh token thời hạn `7 ngày` đặt trong cookie `httpOnly` (`SameSite=Lax`, tự bật `Secure` khi `NODE_ENV=production`), xoay vòng (rotation) mỗi lần làm mới và chỉ lưu bản băm **SHA-256** trong bảng `refresh_tokens`; có tác vụ nền dọn bản ghi hết hạn mỗi 6 giờ.
  - Mật khẩu băm bằng `crypto.scryptSync` kèm salt ngẫu nhiên 16 byte; mã OTP 6 số lưu bản băm SHA-256 gắn `user_id`, hết hạn sau 10 phút và giới hạn số lần thử sai.
- **Phòng vệ tầng HTTP (`server/http.ts`):**
  - Tắt header `X-Powered-By`, thiết lập `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` và `Strict-Transport-Security` (production).
  - Rate limiter cho các endpoint nhạy cảm (`/api/auth/login`, `/api/auth/refresh`, `/api/auth/forgot-password/*`, đổi mật khẩu).
  - Kiểm tra header `Origin` / `Referer` (`checkCookieOrigin`) chống CSRF cho các endpoint dùng cookie refresh.
  - Chính sách `Cache-Control: no-store` cho phản hồi API.
- **Chống rò rỉ thông tin nội bộ:**
  - Không trả về tên biến môi trường (`.env`, `GOOGLE_CLIENT_*`, `SMTP_*`, `missingEnv`), không trả về `mockCode` qua HTTP JSON, không trả về `stored_rel_path` (đường dẫn file trên đĩa máy chủ) hay chi tiết lỗi nội bộ của dịch vụ bên thứ ba ra UI.
- **Toàn vẹn dữ liệu:**
  - Khóa ngoại, chỉ mục duy nhất (`uq_users_student_code`, `uq_tasks_project_code`, `uq_classes_invite_code`) và ràng buộc `CHECK` trong PostgreSQL (đặc biệt ép cứng mô hình tin nhắn `1-N / N-1` ngay ở tầng bảng `messages`).
  - Toàn bộ thao tác đa bước (upload tệp + phiên bản có rollback xóa file đĩa, đổi mật khẩu + thu hồi refresh token, chấm điểm + ghi lịch sử, chia đều trọng số, nhập Excel tài khoản, xóa phân cấp) chạy trong `withTransaction`.
- **Vận hành an toàn:**
  - Graceful shutdown khi nhận `SIGINT` / `SIGTERM` (đóng Socket.IO, HTTP server, dọn timer nền và đóng PostgreSQL pool).

---

## 5. Phân tích và thiết kế hệ thống (UML 2.5)

### 5.1. Biểu đồ ca sử dụng (Use Case Diagram)

Thể hiện 4 tác nhân chính (với quan hệ tổng quát hóa `Trưởng nhóm --|> Thành viên`), ranh giới hệ thống DATAHUB, các ca sử dụng hình bầu dục và quan hệ phụ thuộc đúng hướng theo OMG UML 2.5.1 (`<<extend>>` hướng từ ca mở rộng về ca gốc; `<<include>>` hướng từ ca gốc sang ca bao hàm).

![Biểu đồ ca sử dụng tổng quát của hệ thống DATAHUB](docs/images/use-case.svg)

**Hình 5.1:** Biểu đồ ca sử dụng tổng quát của hệ thống DATAHUB

### 5.2. Biểu đồ lớp (Class Diagram)

Ánh xạ trực tiếp từ schema PostgreSQL (`server/schema.sql`) và lõi chấm điểm (`server/scoring.ts`), hiển thị đầy đủ `<<enum>>`, `<<service>>`, phạm vi truy cập (`-` thuộc tính private, `+` phương thức public), kế thừa (`<|--`), hợp thành (`*--`), kết tập (`o--`), phụ thuộc (`..>`) và bội số quan hệ (`1`, `0..1`, `0..*`, `1..*`).

![Biểu đồ lớp chi tiết các thực thể và dịch vụ chấm điểm](docs/images/class-diagram.svg)

**Hình 5.2:** Biểu đồ lớp chi tiết các thực thể và dịch vụ chấm điểm

### 5.3. Biểu đồ tuần tự BCE (Sequence Diagram - Boundary, Control, Entity)

Phân tách tường minh 3 tầng **Boundary - Control - Entity**, đánh số thông điệp tự động `[01]..[n]`, có thanh kích hoạt vòng đời (activation bar), khung tương tác kết hợp (`alt / else`, `opt`, `group`), mũi tên đồng bộ (`->`), phản hồi (`-->>`) và thông điệp bất đồng bộ (`->>`).

**a) Luồng đăng nhập, đổi mật khẩu lần đầu qua OTP và cấp phiên JWT**

![Biểu đồ tuần tự luồng đăng nhập và xác thực OTP](docs/images/sequence-auth.svg)

**Hình 5.3:** Biểu đồ tuần tự luồng đăng nhập và xác thực OTP

**b) Luồng nhắn tin thời gian thực 2 chiều (1-N / N-1) và đồng bộ trạng thái đã đọc**

![Biểu đồ tuần tự luồng nhắn tin thời gian thực 1-N và N-1](docs/images/sequence-realtime-chat.svg)

**Hình 5.4:** Biểu đồ tuần tự luồng nhắn tin thời gian thực 1-N và N-1

### 5.4. Biểu đồ hoạt động phân làn (Activity Diagram with Swimlanes)

Phân rõ trách nhiệm trên 4 làn xử lý (`Trưởng nhóm`, `Thành viên`, `Hệ thống DATAHUB`, `Giảng viên`) từ điểm bắt đầu, vòng lặp nộp bài - chỉnh sửa, tự chuẩn hóa trọng số, nhập điểm gốc nhóm (tùy chọn) đến tính điểm đóng góp WebPA và xuất báo cáo.

![Biểu đồ hoạt động vòng đời nhiệm vụ và chấm điểm đóng góp WebPA](docs/images/activity-task-scoring.svg)

**Hình 5.5:** Biểu đồ hoạt động vòng đời nhiệm vụ và chấm điểm đóng góp WebPA

---

## 6. Kiến trúc hệ thống

DATAHUB áp dụng kiến trúc **Monolith mô-đun hóa một tiến trình Node.js**: frontend React được Vite đóng gói tĩnh vào `dist/` và phục vụ trực tiếp bởi Express (`dist/server.mjs`) trên cùng cổng `3000`, giảm độ phức tạp triển khai và tránh lỗi CORS chéo tên miền.

![Biểu đồ kiến trúc thành phần và triển khai hệ thống DATAHUB](docs/images/component-deployment.svg)

**Hình 6.1:** Biểu đồ kiến trúc thành phần và triển khai hệ thống DATAHUB

Các tầng thành phần chính:

- **Tầng giao diện (`src/`):** React 19 + TypeScript + Tailwind CSS 4. Đồng bộ trạng thái màn hình với URL (`?view=...`, `?joinClass=...`, `?joinGroup=...`), quản lý realtime qua `src/utils/realtime.ts` (tự cập nhật JWT sau refresh và tải bù khi reconnect), chuẩn hóa hộp thoại bằng `Modal` và `ConfirmDialog`, bảo vệ lỗi render bằng `ErrorBoundary`.
- **Tầng điều phối ứng dụng (`server.ts` - 103 dòng):** Khởi tạo Express, security headers, parser JSON/Cookie, middleware phát sự kiện `data:changed` theo phạm vi (loại trừ `/auth/` và `/messages/`), gắn 7 router nghiệp vụ, gắn Socket.IO và xử lý tắt máy chủ an toàn.
- **Tầng nghiệp vụ (`server/routes/` và các module lõi):**
  - 7 router phẳng: `auth.ts`, `hierarchy.ts`, `workspace.ts`, `files.ts`, `scores.ts`, `messages.ts`, `admin.ts`.
  - Các module chuyên trách: `auth.ts`, `db.ts`, `http.ts`, `realtime.ts`, `scoring.ts`, `pdf.ts`, `mail.ts`, `storage.ts`, `validation.ts`, `shared.ts`.
- **Tầng dữ liệu (`server/schema.sql`, PostgreSQL):** Schema idempotent tự khởi tạo khi chạy máy chủ; không còn SQLite.

---

## 7. Thiết kế cơ sở dữ liệu

Schema đầy đủ nằm tại `server/schema.sql` (tương thích PostgreSQL 14 trở lên; đã kiểm chứng trên PostgreSQL 18).

| Nhóm nghiệp vụ | Bảng / View | Mô tả chính |
| --- | --- | --- |
| **Tài khoản & phiên** | `users`, `refresh_tokens`, `password_change_codes` | Quản lý 4 vai trò, mã sinh viên duy nhất (`uq_users_student_code`), cờ đổi mật khẩu lần đầu, lưu bản băm SHA-256 refresh token và mã OTP. |
| **Phân cấp học vụ** | `faculties`, `courses`, `course_lecturers`, `classes`, `class_members` | Cây `Khoa -> Khóa -> Lớp học phần`, phân công giảng viên theo khóa, mã mời QR lớp (`invite_code`) và danh sách trưởng nhóm/sinh viên trong lớp. |
| **Nhóm & Dự án** | `groups`, `group_members`, `projects`, `project_members` | Nhóm thuộc lớp (`groups.class_id`), mã mời QR nhóm, dự án thuộc nhóm kèm `lecturer_score` (0-10) và `scoring_mode` (`webpa_soft` / `webpa_strict`). |
| **Nhiệm vụ & Chấm điểm** | `tasks`, `task_comments`, `task_evaluations` | Mã nhiệm vụ duy nhất theo dự án, trọng số `weight_percent`, mức đánh giá `evaluated_percent`, nộp trễ `submitted_at`/`late_minutes`, bình luận và lịch sử thay đổi điểm/trọng số. |
| **Kho tài liệu** | `file_assets`, `file_versions` | Nhóm tài liệu logic theo dự án/nhiệm vụ, đánh số phiên bản, lưu `sha256_hash`, kích thước và cờ bản chính thức `is_official`. |
| **Nhắn tin realtime** | `messages`, `message_reads` | Ép cứng ràng buộc `CHECK` mô hình 1-N (`admin/lecturer -> group`) và N-1 (`leader/member -> lecturer`), theo dõi trạng thái đã đọc theo từng người dùng. |
| **Thông báo & Nhật ký** | `notifications`, `activity_logs`, `admin_audit_logs`, `system_settings` | Thông báo trong ứng dụng, nhật ký hoạt động nhóm, nhật ký quản trị và cấu hình hệ thống (giới hạn tệp, đuôi file cho phép). |
| **Báo cáo tiến độ** | `group_progress` (view), `group_progress_snapshots` | Tính tổng hợp tiến độ/tỷ lệ duyệt/quá hạn theo nhóm và lưu ảnh chụp theo ngày phục vụ biểu đồ. |
| **Tích hợp mở rộng** | `google_connections`, `sheets_syncs` | Lưu trạng thái kết nối Google OAuth (mã hóa AES-256-GCM) và lịch sử đồng bộ Sheets (ẩn trên UI khi chưa cấu hình). |

---

## 8. Thuật toán chấm điểm đóng góp công bằng (WebPA) và luồng nghiệp vụ

### 8.1. Tự chuẩn hóa trọng số nhiệm vụ (hết lỗi khóa khi khác 100%)

Thay vì chặn lỗi `400` khi tổng trọng số dự án khác `100%` (ví dụ 3 nhiệm vụ `33 + 33 + 33 = 99%`, 7 nhiệm vụ, hoặc mới thêm/xóa nhiệm vụ), lõi tính toán tại `server/scoring.ts` tự chuẩn hóa mọi nhiệm vụ về tổng `100%`:

$$w_i^{\text{thực}} = \begin{cases} \dfrac{w_i}{\sum_{j=1}^{m} w_j} \times 100\% & \text{nếu } \sum w_j > 0 \\[8pt] \dfrac{100\%}{m} & \text{nếu tất cả } w_j = 0 \end{cases}$$

Trưởng nhóm vẫn có nút **Chia đều 100%** (chia tròn 2 chữ số thập phân, phần tử cuối bù phần dư để tổng đạt chính xác `100.00%`) và ô sửa trọng số nhanh ngay trên từng dòng của Bảng điểm.

### 8.2. Công thức tính điểm cá nhân theo độ đóng góp (WebPA)

Xét một dự án thuộc nhóm có đủ $N$ thành viên (lấy từ `group_members`, tính cả thành viên không nhận nhiệm vụ nào):

1. **Tiến độ và điểm gốc của nhóm ($G$):**
   $$P_{\text{nhóm}} = \sum_{i=1}^{m} w_i^{\text{thực}} \times \frac{\text{evaluated}_i}{100}, \qquad G = \begin{cases} \text{lecturer\_score} & \text{nếu giảng viên nhập điểm nhóm} \\ P_{\text{nhóm}} / 10 & \text{nếu dùng điểm tự tính} \end{cases}$$
2. **Đóng góp thực tế và hệ số đóng góp của từng thành viên $u$:**
   $$C_u = \sum_{t \in \text{tasks}(u)} w_t^{\text{thực}} \times \frac{\text{evaluated}_t}{100}, \qquad p_u = \frac{C_u}{\sum_{v=1}^{N} C_v} \times 100\%, \qquad k_u = \frac{p_u}{100\% / N}$$
3. **Điểm cá nhân (thang 10, làm tròn 1 chữ số thập phân):**
   $$\text{Điểm}_u = \begin{cases} 0.0 & \text{nếu } C_u = 0 \text{ (không có đóng góp)} \\[6pt] \min\!\Bigl(10,\; G \times \bigl((1 - \alpha) + \alpha \cdot k_u\bigr)\Bigr) & \text{nếu } C_u > 0 \end{cases}$$
   - **Chế độ mặc định - WebPA mềm (`webpa_soft`, $\alpha = 0.5$):** 50% điểm chung nhóm + 50% theo độ đóng góp (tránh sốc điểm khi chia việc lệch nhẹ, vẫn thưởng rõ người gánh nhóm và chấm `0.0` cho người không làm).
   - **Chế độ tùy chọn - WebPA chặt (`webpa_strict`, $\alpha = 1.0$):** Phân hóa tuyệt đối theo đúng tỷ lệ đóng góp $G \times k_u$.

**Ví dụ minh họa** (nhóm 4 sinh viên, điểm nhóm $G = 8.0$, mức đóng góp chuẩn $25\%$/người):

| Thành viên | Đóng góp thực ($p_u$) | Hệ số ($k_u$) | WebPA mềm 50/50 (Mặc định) | WebPA chặt 100% |
| --- | :---: | :---: | :---: | :---: |
| Sinh viên A (gánh nhóm) | `35%` | `1.40` | **9.6** | **10.0** |
| Sinh viên B (làm đều) | `25%` | `1.00` | **8.0** | **8.0** |
| Sinh viên C (lệch nhẹ do chia bài) | `20%` | `0.80` | **7.2** | **6.4** |
| Sinh viên D (làm rất ít) | `10%` | `0.40` | **5.6** | **3.2** |
| Sinh viên E (không đóng góp) | `0%` | `0.00` | **0.0** | **0.0** |

### 8.3. Tóm tắt 6 luồng nghiệp vụ chính

1. **Khởi tạo & cấp tài khoản:** Admin tạo Khoa -> Khóa -> cấp tài khoản Giảng viên/Sinh viên (lẻ hoặc Excel) -> phân công giảng viên theo khóa -> người dùng đổi mật khẩu lần đầu qua OTP 6 số.
2. **Tạo lớp, nhóm & tham gia bằng QR:** Giảng viên tạo lớp học phần, sinh nhanh `Nhóm 1..N`, cấp QR lớp -> trưởng nhóm quét QR hoặc nhập mã để vào lớp, chọn nhóm trống, cấp QR nhóm cho thành viên.
3. **Thực hiện nhiệm vụ tự chọn:** Trưởng nhóm tạo dự án và nhiệm vụ -> thành viên tự nhận việc, nộp tệp theo phiên bản, nộp bài -> trưởng nhóm duyệt hoặc yêu cầu chỉnh sửa.
4. **Quản trị tài liệu:** Tải tệp lên theo dự án/nhiệm vụ, tự tăng phiên bản, kiểm tra SHA-256, so sánh diff, đánh dấu bản chính thức và chỉ người tải lên mới được xóa.
5. **Chấm điểm & báo cáo:** Trưởng nhóm đánh giá `%` hoàn thành từng nhiệm vụ (không bị chặn khi tổng trọng số khác 100%) -> giảng viên có thể nhập điểm gốc nhóm và chọn chế độ WebPA -> xuất Excel bảng điểm và PDF tiến độ.
6. **Trao đổi realtime 1-N / N-1:** Giảng viên gửi thông báo tới toàn bộ nhóm; từng sinh viên trao đổi riêng với giảng viên qua Socket.IO kèm trạng thái đã đọc và tải bù khi mất mạng.

---

## 9. Danh mục API chính

| Router | Nhóm endpoint tiêu biểu | Chức năng |
| --- | --- | --- |
| `server/routes/auth.ts` | `/api/auth/login`, `/refresh`, `/logout`, `/me`, `/change-password`, `/first-login/*`, `/forgot-password/*` | Đăng nhập theo vai trò, xoay vòng refresh token, đổi mật khẩu, quên mật khẩu OTP. |
| `server/routes/hierarchy.ts` | `/api/faculties`, `/api/courses`, `/api/classes`, `/api/classes/:id/invite-qr`, `/api/classes/join/:code`, `/api/groups`, `/api/groups/:id/invite-qr`, `/api/groups/join/:code`, `/api/groups/:id/claim` | Quản lý cây Khoa - Khóa - Lớp - Nhóm, tạo/tham gia QR, nhận nhóm, quản lý thành viên. |
| `server/routes/workspace.ts` | `/api/dashboard`, `/api/projects`, `/api/tasks`, `/api/tasks/:id/comments`, `/api/search`, `/api/notifications`, `/api/lecturer/progress` | Tổng quan, dự án, nhiệm vụ (`claim`/`unclaim`/`submit`/`approve`), bình luận, tìm kiếm, thông báo. |
| `server/routes/files.ts` | `/api/files`, `/api/files/upload`, `/api/versions`, `/api/versions/:id/download`, `/api/versions/diff`, `/api/versions/:id/restore`, `/api/versions/:id/official` | Tải lên/tải xuống tài liệu, lịch sử phiên bản, diff văn bản, khôi phục, đánh dấu bản chính thức. |
| `server/routes/scores.ts` | `/api/scores`, `/api/scores/mine`, `/api/tasks/:id/evaluate`, `/api/projects/:id/weights/equalize`, `/api/projects/:id/scoring`, `/api/scores/export.xlsx`, `/api/progress/export.pdf`, `/api/progress/chart` | Chấm điểm WebPA, chia đều trọng số, điểm gốc nhóm GV, biểu đồ tiến độ, xuất Excel và PDF Unicode. |
| `server/routes/messages.ts` | `/api/messages/groups`, `/api/messages/groups/:groupId`, `/api/messages/groups/:groupId/read` | Danh sách hội thoại, gửi/nhận tin 1-N và N-1, đánh dấu đã đọc. |
| `server/routes/admin.ts` | `/api/admin/users`, `/api/admin/users/import`, `/api/admin/users/export.xlsx`, `/api/admin/settings`, `/api/admin/audit-logs` | Quản lý người dùng, nhập/xuất Excel, cấu hình hệ thống, nhật ký quản trị. |

---

## 10. Công nghệ sử dụng và quy chuẩn giao diện LMS

### 10.1. Ngăn xếp công nghệ

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 4, Lucide React, Socket.IO Client 4.
- **Backend:** Node.js (ESM), Express 4, TypeScript (`tsx` cho dev, `esbuild` đóng gói `dist/server.mjs` cho production), Socket.IO 4.
- **Cơ sở dữ liệu:** PostgreSQL (`pg` connection pool, transaction tường minh).
- **Xử lý tệp, báo cáo & truyền thông:** Multer (upload), `xlsx` (nhập/xuất Excel), `pdfkit` (PDF tiếng Việt nhúng font Unicode), `qrcode` (tạo QR), `nodemailer` (gửi OTP qua SMTP).

### 10.2. Quy chuẩn giao diện LMS tối giản

- **Bảng màu đồng nhất:** Chỉ sử dụng **Đỏ** cho hành động chính và điểm nhấn thương hiệu + **khung Trắng / trung tính** cho thẻ, bảng, nút phụ và hộp thoại (không dùng màu cầu kỳ lạc tông).
- **Tập trung dữ liệu:** Tiêu đề màn hình đứng độc lập, không thêm dòng mô tả thừa dưới H1; mọi hộp thoại và xác nhận nguy hiểm dùng chung `Modal` và `ConfirmDialog` (hỗ trợ phím `Esc`, khóa cuộn nền, không dùng `window.confirm` gốc của trình duyệt).

---

## 11. Cấu trúc thư mục

```text
datahub/
├── index.html                  # Trang gốc ứng dụng SPA
├── server.ts                   # Điểm vào Express: middleware, 7 router, Socket.IO, graceful shutdown
├── vite.config.ts              # Cấu hình build Vite
├── tsconfig.json               # Cấu hình TypeScript
├── package.json                # Khai báo phụ thuộc và scripts
├── .env.example                # Mẫu biến môi trường (không chứa bí mật thật)
├── README.md                   # Báo cáo kỹ thuật tổng thể dự án (tài liệu này)
├── CHUC-NANG-HE-THONG.md       # Đặc tả chi tiết chức năng hệ thống
├── docs/
│   ├── uml/                    # 6 tệp nguồn sơ đồ UML 2.5 (.puml)
│   ├── images/                 # 6 ảnh vector sơ đồ UML 2.5 (.svg)
│   └── architecture.svg        # Sơ đồ tổng quan kiến trúc hệ thống (SVG)
├── src/
│   ├── App.tsx                 # Khung giao diện, đồng bộ URL, QR join, đổi mật khẩu
│   ├── main.tsx                # Điểm vào React kèm ErrorBoundary
│   ├── index.css               # Hệ màu chuẩn LMS (Đỏ - Trắng) và lớp tiện ích
│   ├── types.ts                # Kiểu dữ liệu dùng chung phía frontend
│   ├── api/client.ts           # HTTP client kèm tự động refresh JWT và đồng bộ Socket.IO
│   ├── assets/                 # Hình minh họa đăng nhập và ảnh đại diện mặc định
│   ├── components/             # Các màn hình và thành phần dùng chung (Modal, ConfirmDialog, ScoresView, MessagesView...)
│   │   └── hierarchy/helpers.ts
│   └── utils/                  # hubLogic, clipboard (hỗ trợ HTTP LAN), realtime client, unit test
├── server/
│   ├── schema.sql              # Schema PostgreSQL idempotent tự khởi tạo
│   ├── db.ts                   # Pool PostgreSQL, withTransaction, dọn token hết hạn
│   ├── auth.ts                 # JWT HS256, refresh cookie httpOnly, scrypt, phân quyền nhóm/lớp
│   ├── http.ts                 # Security headers, rate limiter, kiểm tra Origin CSRF
│   ├── realtime.ts             # Socket.IO JWT, phát sự kiện theo phạm vi nhóm/lớp/người dùng
│   ├── scoring.ts              # Lõi tính điểm WebPA mềm/chặt và tự chuẩn hóa trọng số
│   ├── scoring.test.ts         # Unit test thuật toán chấm điểm đóng góp
│   ├── security.test.ts        # Unit test bảo mật HTTP và xuất PDF tiếng Việt
│   ├── validation.ts           # Kiểm tra hợp lệ tệp tải lên, SHA-256, line diff
│   ├── validation.test.ts      # Unit test kiểm tra dữ liệu và diff
│   ├── pdf.ts                  # Xuất báo cáo PDF tiếng Việt có dấu đa trang
│   ├── mail.ts                 # Gửi mã OTP qua SMTP
│   ├── storage.ts              # Lưu/đọc tệp tài liệu an toàn trong uploads/
│   ├── shared.ts               # Hàm nghiệp vụ dùng chung giữa các router
│   └── routes/                 # 7 router phẳng: auth, hierarchy, workspace, files, scores, messages, admin
└── scripts/                    # Bộ kiểm thử tự động, quét bảo mật và script tạo admin (tao_admin.py)
```

---

## 12. Yêu cầu môi trường, biến môi trường và cài đặt

### 12.1. Yêu cầu môi trường

- **Node.js** bản LTS (đã kiểm chứng trên Node.js v24) và `npm`.
- **PostgreSQL 14+** đang chạy (trên Windows kiểm tra dịch vụ `postgresql-x64-18` hoặc phiên bản tương ứng đang ở trạng thái `Running`). Hệ thống không dùng SQLite hay SQL Server.

### 12.2. Biến môi trường (`.env`)

Sao chép `.env.example` thành `.env` tại thư mục gốc (tệp `.env` đã được chặn bởi `.gitignore`, tuyệt đối không đưa lên Git):

| Biến | Bắt buộc | Ý nghĩa |
| --- | --- | --- |
| `DATABASE_URL` | Có | Chuỗi kết nối PostgreSQL, ví dụ `postgres://<user>:<password>@localhost:5432/datahub` |
| `JWT_SECRET` | Có | Khóa bí mật ký JWT HS256 (tối thiểu 32 ký tự ngẫu nhiên) |
| `REFRESH_SECRET` | Không | Khóa riêng cho refresh token (để trống sẽ tự suy ra từ `JWT_SECRET`) |
| `PORT` | Không | Cổng lắng nghe HTTP/Socket.IO, mặc định `3000` |
| `NODE_ENV` | Không | Đặt `production` khi triển khai thật để bật cờ cookie `Secure` và phục vụ gói `dist/` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | Cho OTP email | Máy chủ SMTP (ví dụ Gmail `smtp.gmail.com`, cổng `587`, `false`) |
| `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Cho OTP email | Tài khoản gửi và App Password (không dùng mật khẩu đăng nhập Gmail thường) |
| `SMTP_MOCK` | Không | Đặt `true` trong môi trường kiểm thử để không gửi email thật ra ngoài |

### 12.3. Khởi tạo cơ sở dữ liệu (PostgreSQL) và cài đặt

Kho mã nguồn chỉ cung cấp **cấu trúc CSDL chuẩn (`server/schema.sql`)** cùng hướng dẫn cài đặt cục bộ - không kèm dữ liệu demo, không kèm tài khoản mẫu và tuyệt đối không chứa thông tin kết nối hay mật khẩu thật.

```bash
# 1. Tạo tài khoản và database PostgreSQL trên máy của bạn (chạy trong psql bằng quyền quản trị)
#    CREATE USER datahub WITH PASSWORD '<mat-khau-manh>';
#    CREATE DATABASE datahub OWNER datahub;

# 2. (Tùy chọn) Áp dụng trước schema DDL thủ công, hoặc để server tự chạy server/schema.sql khi khởi động:
#    psql -U datahub -d datahub -f server/schema.sql

# 3. Cài đặt thư viện
npm install

# 4. Tạo tệp .env từ .env.example và tự điền DATABASE_URL, JWT_SECRET (và SMTP nếu dùng OTP thật)

# 5a. Chạy chế độ phát triển (cổng 3000, tự khởi tạo schema PostgreSQL nếu chưa có bảng)
npm run dev

# 5b. Hoặc đóng gói và chạy bản production
npm run build
npm start
```

Truy cập `http://localhost:3000` và kiểm tra trạng thái máy chủ qua `GET http://localhost:3000/api/health` (kỳ vọng `200 {"ok":true,"service":"DATAHUB"}`).

---

## 13. Tài khoản và quy trình khởi tạo vận hành

1. **Không có đăng ký công khai** và không nhúng tài khoản/mật khẩu cứng trong mã nguồn. Màn hình đăng nhập chia 3 thẻ vai trò: **Admin**, **Giảng viên**, **Sinh viên**.
2. **Tạo tài khoản Admin đầu tiên:** Chạy một lần `python scripts/tao_admin.py` và nhập thông tin theo hướng dẫn (mật khẩu được băm một chiều `scrypt` trước khi lưu vào PostgreSQL).
3. **Vận hành theo phân cấp:**
   - **Admin** đăng nhập -> tạo Khoa, Khóa -> cấp tài khoản Giảng viên và Sinh viên (lẻ hoặc nhập Excel hàng loạt) -> phân công giảng viên phụ trách khóa.
   - **Giảng viên** đăng nhập -> tạo Lớp học phần, sinh nhanh `Nhóm 1..N`, phát mã QR lớp.
   - **Trưởng nhóm** quét QR/nhập mã vào lớp -> nhận nhóm trống -> phát mã QR nhóm để thành viên tham gia và bắt đầu phân công nhiệm vụ.

---

## 14. Các lệnh thường dùng và kết quả kiểm thử

### 14.1. Danh sách lệnh

| Lệnh | Mục đích |
| --- | --- |
| `npm run dev` | Chạy phát triển (`tsx server.ts`) |
| `npm run build` | Build frontend Vite vào `dist/` và bundle backend thành `dist/server.mjs` |
| `npm start` | Chạy máy chủ production (`node dist/server.mjs`) |
| `npm run lint` | Kiểm tra toàn bộ kiểu TypeScript (`tsc --noEmit`) |
| `npm test` | Chạy unit test (`validation`, `hubLogic`, `security`, `scoring`) |
| `npm run test:integration` | Chạy kiểm thử tích hợp end-to-end (`scripts/test-datahub.mjs`) |
| `npm run clean` | Xóa thư mục `dist/` |

### 14.2. Kết quả kiểm thử đã xác minh (bản 21/12/2026)

| Bộ kiểm tra | Lệnh thực thi | Kết quả xác minh |
| --- | --- | --- |
| Kiểm tra kiểu TypeScript | `npm run lint` | **PASS** (0 lỗi) |
| Kiểm thử đơn vị (Unit tests) | `npm test` | **18/18 PASS** (`validation`, `hubLogic`, `security`, `scoring` - gồm 5 ca WebPA mềm/chặt và tự chuẩn hóa trọng số) |
| Đóng gói production | `npm run build` | **PASS** (`dist/index.html`, `dist/server.mjs`) |
| Kiểm tra bí mật ghi cứng | `node scripts/test-no-hardcoded-secrets.mjs` | **PASS** (0 mật khẩu/secret ghi cứng) |
| Kiểm tra vệ sinh mã nguồn | `node scripts/test-code-hygiene.mjs` | **PASS** |
| Kiểm thử realtime & tạo lớp/nhóm/QR | `node scripts/test-realtime.mjs` | **21/21 PASS** (dữ liệu thật được giữ nguyên sau dọn dẹp) |
| Kiểm thử tích hợp toàn luồng | `node scripts/test-datahub.mjs` (trên `dist/server.mjs`, `SMTP_MOCK=true`) | **41/41 PASS** (đăng nhập 3 vai trò, chấm điểm khi tổng trọng số != 100%, WebPA mềm/chặt, điểm nhóm GV, chia đều 100%, xuất Excel/PDF, security headers, chống rò rỉ `.env`/`stored_rel_path`/`mockCode`, quên mật khẩu OTP, đổi mật khẩu, nhắn tin realtime 2 chiều 1-N/N-1 cô lập + `/read`) |

---

## 15. Trạng thái hiện tại và hướng phát triển

### 15.1. Đã hoàn thiện và xác minh

- Kiến trúc PostgreSQL thuần, tách phẳng 7 router, giao dịch DB (`withTransaction`) và tắt máy chủ an toàn.
- Bảo mật xác thực (JWT in-memory + refresh cookie xoay vòng + OTP quên/đổi mật khẩu), security headers, rate limit, CSRF Origin check và chặn lộ cấu hình/đường dẫn máy chủ.
- Cơ chế chấm điểm đóng góp công bằng WebPA (Mềm 50/50 & Chặt 100%), tự chuẩn hóa trọng số, chia đều 100%, điểm gốc nhóm của giảng viên, xuất Excel và xuất PDF tiếng Việt có dấu.
- Luồng QR lớp/nhóm ổn định (tái sử dụng mã hiện có, hỗ trợ nhập mã thủ công, hỗ trợ sao chép qua HTTP LAN) và nhắn tin realtime 2 chiều 1-N/N-1 cô lập chặt chẽ.
- Giao diện LMS Đỏ - Trắng thống nhất, đồng bộ toàn bộ `Modal` và `ConfirmDialog`.

### 15.2. Giới hạn hiện tại và hướng mở rộng

- **Đồng bộ Google Sheets:** Đã có sẵn mã nguồn OAuth 2.0 và đẩy dữ liệu bảng điểm một chiều, nhưng chưa bật cấu hình Google OAuth thực tế nên các nút Google Sheets được ẩn tự động trên giao diện cho đến khi quản trị viên cấu hình đầy đủ.
- **Kiểm thử luồng cũ:** Script cũ `scripts/test-flow-qr.mjs` còn 2 bước kỳ vọng giảng viên trực tiếp tạo nhiệm vụ (`POST /api/tasks`), trong khi quy tắc phân quyền hiện hành giữ nguyên quyền tạo/quản lý nhiệm vụ thuộc về trưởng nhóm (`403` với giảng viên).
- **Hướng mở rộng tiếp theo:** Tách code-splitting phía frontend để giảm kích thước bundle chính, bổ sung đánh giá chéo giữa các thành viên (peer review) như nguồn tham chiếu cho trưởng nhóm, và hỗ trợ thông báo qua email khi sắp đến hạn nộp bài.
#   d a t a h u b . n h o m s i x g a y  
 