# SDLC — DATAHUB

Tài liệu vòng đời phát triển phần mềm (Software Development Life Cycle) của DATAHUB.
Ngày lập: 18/12/2026. Trạng thái: bản để Thắng đọc và duyệt trước khi triển khai giai đoạn tiếp theo.
Tài liệu liên quan: `AGENTS.md`, `CHUC-NANG-HE-THONG.md`, `DE-XUAT-GIAO-DIEN.md`, `KE-HOACH-NANG-CAP.md`, `server/schema.sql`.

> Mô hình phân cấp đã chốt (Thắng đính chính 18/12/2026): **Khoa → Khóa (K11, K12...) → Lớp học phần/môn học → Nhóm → Dự án → Công việc → Tài liệu/Phiên bản**. Học theo tín chỉ nên **không có lớp hành chính cố định**; "lớp" là lớp học phần theo môn thuộc một khóa (ví dụ giảng viên phụ trách khóa K11 tạo lớp học phần Quản lý toán rời rạc). Quyền giảng viên gắn theo **phân công từng khóa/lớp**, không cố định theo người: năm này dạy khóa/lớp này, năm sau dạy khóa/lớp khác. Định hướng giao diện: tổ chức dữ liệu theo phân cấp trên, sidebar theo vai trò và breadcrumb theo ngữ cảnh; chỉ lấy tinh thần tổ chức của hệ quản lý học tập, không đưa thuật ngữ của nó vào sản phẩm. Tên gọi giữ tiếng Việt nghiệp vụ: Khoa, Khóa, Lớp học phần, Nhóm, Dự án, Công việc, Tài liệu.
>
> Thứ tự làm đã chốt: **hoàn thiện phân cấp trước, xong mới qua giao diện**. Đợt phân cấp đã xong code; đợt giao diện đã triển khai 18/12/2026: đăng nhập chia ba chế độ Admin/Giảng viên/Sinh viên (máy chủ kiểm tra vai trò khớp chế độ), panel đóng/mở được nhớ trạng thái, menu gọn theo vai trò — admin chỉ Khoa/Khóa/Tài khoản/Phân công và tổng quan tối thiểu, không nhiệm vụ/dự án/tài liệu (mục 5.2, 5.4). Chờ kiểm chứng trên máy thật.

---

## 1. Tổng quan và mục tiêu

### 1.1. Sản phẩm là gì

DATAHUB là hệ thống quản lý công việc nhóm cho đồ án: quản lý nhóm/dự án/công việc, lưu trữ tài liệu tập trung kèm lịch sử phiên bản, nhật ký hoạt động và đóng góp của từng thành viên. Người dùng gồm bốn vai trò: quản trị viên (admin), giảng viên (lecturer), trưởng nhóm (leader), thành viên (member).

### 1.2. Vấn đề cần giải quyết

- Tài liệu đồ án nằm rải rác (chat, email, máy cá nhân), không biết bản nào là bản chính thức, ai đã sửa gì.
- Giảng viên không có nơi xem tổng thể các nhóm trong lớp của mình và tiến độ từng nhóm.
- Việc tải tệp đứng rời khỏi ngữ cảnh nhóm/dự án/công việc, người dùng phải tự ghép đúng chỗ.
- Tài khoản và phân quyền chưa theo đúng thực tế trường học: giảng viên và sinh viên phải do nhà trường (admin) cấp, sinh viên đăng nhập bằng mã sinh viên.

### 1.3. Mục tiêu của giai đoạn tiếp theo

1. Hoàn thiện mô hình phân cấp Khoa → Khóa → Lớp học phần → Nhóm → Dự án → Công việc → Tài liệu/Phiên bản ở cả API và giao diện tối thiểu (backend phân cấp đã triển khai, chờ kiểm chứng máy thật; giao diện hoàn chỉnh ở đợt sau).
2. Cấp tài khoản từ trên xuống với phân quyền admin đơn giản, hợp lý (Thắng chốt 18/12/2026): admin tạo **khoa**, tạo **khóa** thuộc khoa (K11, K12...), tạo tài khoản giảng viên, tạo tài khoản sinh viên — từng người hoặc hàng loạt bằng nhập file Excel, mật khẩu mặc định ban đầu — và **phân công giảng viên phụ trách vào đúng khóa** (`course_lecturers`); giảng viên chỉ tạo lớp học phần trong khóa mình được phân công. Giảng viên đăng nhập bằng Gmail được cấp; sinh viên đăng nhập bằng mã sinh viên cho dễ quản lý. Cách cấp mật khẩu mặc định an toàn hơn xem đề xuất ở mục 3.6 (không làm nguyên văn mật khẩu bằng Gmail/mã sinh viên mà không có biện pháp kèm theo). Thắng đã chốt thêm (18/12/2026): sinh viên đăng nhập lần đầu bằng mã sinh viên với mật khẩu mặc định thì bắt buộc đổi mật khẩu ngay lần đầu, và việc đổi phải xác thực bằng mã gửi qua Gmail của sinh viên (luồng chi tiết mục 3.6.2).
3. Phân quyền theo chuỗi (Thắng đính chính 18/12/2026): admin là người quản lý cao nhất, tạo khoa/khóa, tạo tài khoản và phân công giảng viên vào khóa/lớp; giảng viên phụ trách tạo **lớp học phần** trong khóa được phân công và thêm trưởng nhóm vào lớp đó; trưởng nhóm thêm thành viên, tạo group của nhóm mình. Quyền giảng viên trên một lớp chỉ có khi là giảng viên phụ trách của chính lớp đó (`classes.lecturer_id`), không suy từ việc từng phụ trách khóa/lớp khác. **Giảng viên không tạo/đăng bài tập** — dự án được bàn giao về cho nhóm quản lý, trưởng nhóm là người quyết định: tải dữ liệu/phần việc cần làm lên group, bắt buộc chia nhiệm vụ rõ của ai (mỗi nhiệm vụ gắn mã nhiệm vụ + mã sinh viên người phụ trách + trọng số %), tự đặt hạn nộp/giới hạn thời gian, đánh giá phần trăm hoàn thành và quy ra điểm thang 10 (công thức và quy tắc mục 3.7). Giảng viên chỉ xem tiến độ phần trăm, trạng thái các nhóm và nhắn tin 1–N/N–1.
4. Nhắn tin theo dự án real-time (Socket.IO) theo mô hình 1–N / N–1: giảng viên gửi tới cả nhóm, sinh viên trả lời chỉ giảng viên nhận.
5. Tải tệp ngay trong ngữ cảnh (từ công việc, từ dự án, từ tài liệu), bỏ màn hình tải tệp đứng rời.
6. Nâng cấp giao diện theo hướng phân cấp: sidebar theo vai trò, breadcrumb theo ngữ cảnh, design token và component dùng chung, trạng thái trống/tải/lỗi thống nhất.

### 1.4. Ngoài phạm vi (chưa làm trong giai đoạn này)

- Sổ điểm chính thức của nhà trường, bài kiểm tra trắc nghiệm. (Đánh giá phần trăm hoàn thành quy điểm thang 10 trong phạm vi nhiệm vụ nhóm do trưởng nhóm quản lý thuộc phạm vi, mục 3.7; điểm này là điểm tham khảo trong hệ thống, không thay sổ điểm chính thức.)
- Video bài giảng, lớp học trực tuyến thời gian thực. **Giảng viên đăng bài tập/giao bài và chốt điểm cũng ngoài luồng chính** (Thắng đính chính 18/12/2026): dự án bàn giao cho nhóm quản lý, trưởng nhóm quyết định và đặt giới hạn thời gian. Khả năng giảng viên can thiệp (gia hạn, chỉnh phần trăm) nếu giữ chỉ là tùy chọn ngoài luồng chính, mặc định tắt, cần Thắng duyệt riêng (mục 3.7.1).
- Thanh toán, đăng ký công khai cho người ngoài trường.
- Ứng dụng di động riêng (web responsive là đủ ở giai đoạn này).

### 1.5. Nguyên tắc xuyên suốt

- **Giao diện ưu tiên số một** (quyết định của Thắng): bố cục rõ, khoảng cách đều, chữ dễ đọc, thao tác ít bước; không dòng mô tả nhỏ dưới tiêu đề H1; không chữ trang trí thừa.
- **Phân quyền kiểm tra phía máy chủ** theo vai trò và theo phạm vi dữ liệu (khóa/lớp/nhóm/dự án); giao diện ẩn nút chỉ là hỗ trợ, không phải lớp bảo mật.
- **Không lưu token trong localStorage**; JWT ký HS256, access token ngắn hạn trong bộ nhớ, refresh token cookie httpOnly.
- **PostgreSQL là cơ sở dữ liệu duy nhất**; SQLite đã xóa khỏi đường chạy chính, không giữ dự phòng.
- Mỗi giai đoạn phải có tiêu chí nghiệm thu kiểm chứng được trên máy thật, không kết luận đạt chỉ từ đọc code.

---

## 2. Hiện trạng

### 2.1. Đã có và đã chạy thật (18/12/2026)

- **PostgreSQL đang chạy thật** trên máy Thắng (dịch vụ `postgresql-x64-18`, tức PostgreSQL 18; tài liệu cũ ghi 14 — cần cập nhật lại tài liệu cho khớp, xem mục 10). Database `datahub` đã tạo, `.env` đã có `JWT_SECRET` và `DATABASE_URL` đúng, server chạy ở `http://localhost:3000`.
- **Admin đầu tiên đã tạo và đăng nhập thành công**: tài khoản admin do Thắng tự đặt mật khẩu, tạo bằng `scripts/tao_admin.py` (mật khẩu băm một chiều scrypt khớp `server/auth.ts`; chạy lại script với cùng email sẽ đặt lại mật khẩu thay vì tạo trùng).
- **Xác thực JWT hoàn chỉnh**: access token 15 phút ký HS256 giữ trong bộ nhớ; refresh token 7 ngày trong cookie httpOnly + bảng `refresh_tokens` (chỉ lưu hash SHA-256, xoay vòng khi refresh, thu hồi khi đăng xuất); tải lại trang giữ phiên; token hết hạn tự refresh một lần rồi thử lại.
- **Schema đầy đủ trong `server/schema.sql`**, chạy tự động khi khởi động, idempotent: 12 bảng gốc (users, groups, group_members, projects, project_members, tasks, task_comments, file_assets, file_versions, activity_logs, refresh_tokens, system_settings) cộng bổ sung 18/12/2026: `courses`, `classes`, `class_members`, `messages`, `message_reads`, `groups.class_id`, `users.must_change_password`, `users.created_by`, chỉ mục duy nhất mã sinh viên, view `group_progress` (tiến độ phần trăm theo nhóm/lớp).
- **Chức năng đang dùng được**: tổng quan (Dashboard), nhóm & dự án, nhiệm vụ (giao việc, tiến độ %, nộp, duyệt/yêu cầu sửa, bình luận), tải tệp + phiên bản (SHA-256, bản chính thức, khôi phục, so sánh diff), kho lưu trữ, nhật ký hoạt động, đóng góp thành viên, quản trị (cấu hình tải tệp, tài khoản, nhóm). Phân quyền phía máy chủ theo 4 vai trò và theo nhóm; giảng viên chỉ đọc và không thấy màn tải tệp.
- **Dữ liệu demo đã gỡ bỏ hoàn toàn**: không còn seed/script demo trong mã nguồn; lối "truy cập nhanh theo vai trò thử nghiệm" đã gỡ khỏi màn đăng nhập; màn đăng nhập đã có nút hiện/ẩn mật khẩu.
- **Tài liệu và skill đã sẵn**: 11 skill trong `skills/` (giao diện, kiến trúc, bảo mật, dữ liệu), `AGENTS.md`, `CHUC-NANG-HE-THONG.md`, `DE-XUAT-GIAO-DIEN.md`, `KE-HOACH-NANG-CAP.md`.

### 2.2. Đã có schema nhưng chưa có API/giao diện

- Khoa/Khóa/Lớp học phần (backend đã triển khai 18/12/2026, chờ kiểm chứng trên máy thật): bảng `faculties`, `courses.faculty_id`, `course_lecturers` (phân công giảng viên theo khóa), `password_change_codes`; API khoa/khóa/phân công, cấp tài khoản từng người + nhập Excel hai bước, lớp học phần theo khóa được phân công, thêm trưởng nhóm, trưởng nhóm tạo group/thêm thành viên. Giao diện tối thiểu cho các luồng này đang làm song song; giao diện hoàn chỉnh để đợt sau (mục 5, giai đoạn B).
- Đăng nhập bằng email hoặc mã sinh viên; tài khoản mật khẩu mặc định bị chặn cấp phiên và buộc đổi mật khẩu lần đầu bằng mã 6 số gửi qua Gmail (SMTP trong `.env`); đăng ký công khai đã tắt ở API.
- Nhắn tin theo nhóm (`messages`, `message_reads`): đã có API + Socket.IO + giao diện + huy hiệu chưa đọc (cập nhật cuối tài liệu).
- Tiến độ phần trăm theo lớp: view `group_progress` đã có, chưa có màn hình chi tiết lớp dùng nó.

### 2.3. Điểm yếu giao diện đã rà soát (chi tiết: `DE-XUAT-GIAO-DIEN.md`)

- Chưa có design token thật: màu, khoảng cách, chiều cao nút, padding card viết tay từng màn nên lệch nhau.
- Focus bàn phím yếu, vùng bấm nhỏ (~28–30px), modal thiếu focus trap/Escape.
- Trạng thái tải/trống/lỗi chưa thống nhất; một số màn lỗi API thành trạng thái trống hoặc "Đang tải" vô hạn (Admin, Activities, Upload).
- Thiếu trạng thái pending chống bấm đúp; hành động nhạy cảm (đổi vai trò, khóa tài khoản, duyệt đạt, đánh dấu bản chính thức) chưa có xác nhận.
- Bảng chưa chuẩn (thiếu scope/min-width/sticky), tràn ngang trên điện thoại; ngày tháng hiển thị không nhất quán; Dashboard 8 KPI trùng lặp.
- Điều hướng hiện phẳng theo chức năng (9 mục sidebar), chưa theo phân cấp dữ liệu: vào một dự án vẫn không thấy mình đang ở lớp/nhóm nào.

### 2.4. Nợ kỹ thuật cần dọn

- File SQLite cũ `data/teamwork_hub.db` và script migration một lần vẫn còn (xóa file cần Thắng cho phép riêng).
- File `reset_pg.ps1` chứa mật khẩu PostgreSQL dạng rõ trên máy — nên xóa sau khi hệ thống ổn định (cần Thắng đồng ý vì là thao tác xóa).
- Tài liệu ghi PostgreSQL 14 trong khi máy đang chạy 18; cần chốt một phiên bản chuẩn cho hướng dẫn cài đặt.
- Chưa chạy `npm run lint` và bộ test trên máy thật sau các thay đổi lớn; chưa kiểm chứng trực quan giao diện ở các khổ màn hình.

---

## 3. Yêu cầu chức năng theo vai trò

Ký hiệu: **[Có]** đã dùng được, **[Mới]** cần làm trong giai đoạn này, **[Sau]** đề xuất giai đoạn sau.

### 3.1. Quản trị viên (admin) — quyền cao nhất, phân quyền đơn giản

Admin chỉ giữ các việc quản trị gốc, không can thiệp nghiệp vụ lớp/nhóm hằng ngày (Thắng chốt 18/12/2026):

1. [Có] Đăng nhập, quản lý tài khoản và vai trò, khóa/mở tài khoản, cấu hình chính sách tải tệp (dung lượng, định dạng).
2. [Mới] Tạo/sửa/ẩn **khoa** rồi **khóa thuộc khoa** (K11, K12...; mã, tên, mô tả, trạng thái) — cấp tổ chức cao nhất do admin quản lý. **Phân công giảng viên phụ trách vào từng khóa**; phân công này quyết định giảng viên được tạo lớp học phần ở khóa nào, đổi theo năm học.
3. [Mới] Tạo tài khoản **giảng viên**: từng người hoặc hàng loạt bằng nhập file Excel; chỉ giảng viên của trường, không tự đăng ký giảng viên. Tên đăng nhập là **Gmail được cấp** của giảng viên. Mật khẩu mặc định ban đầu là **NAU@123** (Thắng đính chính 18/12/2026, thay mặc định Gmail cũ), trừ khi admin tự đặt mật khẩu riêng — nhưng phải kèm biện pháp ở mục 3.6. Tài khoản ghi `created_by` là admin.
4. [Mới] Tạo tài khoản **sinh viên**: từng người hoặc **hàng loạt bằng nhập file Excel**. Tên đăng nhập = **mã sinh viên** (dễ quản lý, không dùng Gmail cho sinh viên). Cấp hàng loạt: mật khẩu mặc định ban đầu theo ý Thắng là chính mã sinh viên; cấp riêng từng người: admin đặt mật khẩu riêng. Cả hai trường hợp đều phải kèm biện pháp ở mục 3.6, `must_change_password = 1`. Gmail nhận mã xác thực đổi mật khẩu lần đầu có hai nguồn (Thắng làm rõ 18/12/2026): sinh viên **tự nhập Gmail của chính mình** ở màn đổi mật khẩu lần đầu để nhận mã 6 số, không nhất thiết phải có sẵn trong Excel. Đề xuất gộp cả hai: file Excel có cột Gmail (không bắt buộc) — nếu hồ sơ đã có Gmail thì gửi mã vào đó và chỉ hiện dạng che một phần; nếu chưa có thì sinh viên tự nhập Gmail, xác thực đúng mã xong mới lưu Gmail đó vào hồ sơ. Luồng chi tiết mục 3.6.2.
5. Admin **không tạo lớp trong luồng chính** (Thắng chốt 18/12/2026): admin tạo khoa/khóa, tạo tài khoản và phân công giảng viên vào khóa; **giảng viên phụ trách tạo lớp học phần của mình trong khóa được phân công** và thêm trưởng nhóm vào lớp. Khi admin tạo lớp hộ (ngoài luồng chính) phải chỉ định giảng viên phụ trách lớp, và hệ thống đồng thời ghi phân công giảng viên đó vào khóa nếu chưa có, để quyền luôn nhất quán theo phân công.
6. [Mới] Đặt lại mật khẩu cho giảng viên/sinh viên khi cần; xem danh sách lớp/nhóm toàn hệ thống để hỗ trợ.
7. [Sau] Nhật ký quản trị riêng (ai tạo khóa/lớp, cấp tài khoản, đổi vai trò, lúc nào) — đề xuất kéo lên làm sớm ở mục 3.6 vì cấp hàng loạt cần truy vết.

### 3.2. Giảng viên (lecturer)

1. [Mới] Đăng nhập bằng **Gmail được cấp** (admin tạo tài khoản); đổi mật khẩu mặc định ở lần đầu — bắt buộc, xem mục 3.6. Đề xuất áp dụng tương tự luồng xác thực bằng mã gửi qua Gmail như sinh viên (mục 3.6.2) cho lần đổi đầu của giảng viên, vì tên đăng nhập chính là Gmail nhận mã nên không cần thêm dữ liệu.
2. [Mới] **Tạo lớp học phần của mình trong khóa được phân công** (bắt buộc chọn khóa thuộc phân công của mình): tên lớp học phần/môn học (ví dụ Quản lý toán rời rạc), mã môn học, học kỳ. Không có lớp hành chính cố định vì học theo tín chỉ. Việc đầu tiên sau đăng nhập nếu chưa có lớp. Admin tạo khoa/khóa, tài khoản và phân công; không tạo lớp thay giảng viên trong luồng chính (mục 3.6.4).
3. [Mới] Xem danh sách lớp học phần mình phụ trách (chỉ các lớp có `lecturer_id` là chính mình): số nhóm, số sinh viên, tiến độ trung bình %.
4. [Mới] Trong một lớp: bảng các nhóm với **tiến độ %**, tỉ lệ đã duyệt %, số việc quá hạn, hoạt động gần đây; bấm vào nhóm xem chi tiết chỉ đọc (dự án, công việc, tài liệu, phiên bản; tải về được, không sửa/tải lên thay sinh viên).
5. [Mới] **Thêm trưởng nhóm vào lớp học phần mình phụ trách** (theo mã sinh viên), quản lý thành viên lớp (loại khỏi lớp, chuyển nhóm).
6. Giảng viên không tạo group/nhóm thay sinh viên trong luồng chính: trưởng nhóm đã được thêm vào lớp tự tạo group của nhóm mình và thêm thành viên (mục 3.3, 3.7).
7. [Mới] **Nhắn tin trong dự án**: tin gửi tới toàn bộ thành viên nhóm (1–N), nhận trả lời của từng sinh viên (N–1), real-time, huy hiệu chưa đọc.
8. [Mới] **Xem tiến độ và đánh giá của các nhóm** (mục 3.7), chỉ đọc: tiến độ phần trăm, trạng thái nhiệm vụ (chưa nộp/đã nộp/đúng hạn/trễ hạn), phần trăm và điểm quy đổi thang 10 do trưởng nhóm đánh giá, lịch sử thay đổi phần trăm. **Giảng viên không đăng bài tập, không đặt hạn nộp, không chốt điểm trong luồng chính** — dự án bàn giao cho nhóm quản lý, trưởng nhóm quyết định. Can thiệp của giảng viên (gia hạn/chỉnh phần trăm) chỉ là tùy chọn ngoài luồng chính, mặc định tắt, cần Thắng duyệt (mục 3.7.1). Nhận khiếu nại của thành viên qua tin nhắn N–1 và trao đổi lại với nhóm qua tin 1–N.
9. [Có] Xem tổng quan, kho lưu trữ, lịch sử phiên bản, nhật ký, đóng góp ở phạm vi được phép — sẽ thu hẹp đúng phạm vi lớp của mình khi phân quyền theo lớp hoàn thiện.

### 3.3. Trưởng nhóm (leader)

1. [Mới] Đăng nhập bằng mã sinh viên; lần đầu bắt buộc đổi mật khẩu ngay, xác thực bằng mã gửi qua Gmail của sinh viên (mục 3.6.2), đổi xong mới vào được hệ thống.
2. [Có] Tạo dự án, giao công việc, duyệt/yêu cầu sửa công việc của thành viên, bình luận.
3. [Mới] **Thêm thành viên vào nhóm** của mình (chọn từ sinh viên trong lớp hoặc theo mã sinh viên).
4. [Mới] Tải tài liệu và tạo phiên bản mới **ngay trong dự án/công việc/tài liệu**, không qua màn tải rời.
5. [Có] Xem tiến độ % của nhóm và đóng góp từng thành viên.
6. [Mới] Nhắn tin cho giảng viên trong dự án (chỉ giảng viên nhận); nhận tin giảng viên gửi cả nhóm real-time.
7. [Mới] **Nhận bàn giao dự án và tạo group của nhóm mình** trong lớp, tải dữ liệu/phần việc cần làm lên group. Trưởng nhóm là người quyết định trong phạm vi nhóm: chia việc, đặt hạn, đánh giá (mục 3.7).
8. [Mới] **Chia nhiệm vụ bắt buộc rõ người** (mục 3.7): mỗi nhiệm vụ có **mã nhiệm vụ**, gắn **mã sinh viên người phụ trách**, **trọng số phần trăm** và **hạn nộp/giới hạn thời gian do trưởng nhóm đặt**; tổng trọng số các nhiệm vụ của nhóm = 100%. Không cho lưu nhiệm vụ không có người phụ trách.
9. [Mới] **Đánh giá phần trăm hoàn thành** cho từng nhiệm vụ/thành viên kèm minh chứng (bản nộp) và lý do, quy ra điểm thang 10; mọi lần đánh giá/chỉnh sửa ghi nhật ký minh bạch, thành viên xem được phần trăm của mình (mục 3.7.5).
10. [Mới] **Tạo bài tập/nhiệm vụ trong group theo luồng giao–nộp quen thuộc** (dạng giống lớp học trực tuyến về luồng, không bê tên vào sản phẩm): mô tả yêu cầu, tài liệu đính kèm, giới hạn thời gian/hạn nộp; ai làm đến đâu nộp lên đấy, nộp lại tạo phiên bản mới (mục 3.7.2–3.7.4).
11. [Mới] **Xuất bảng điểm của nhóm mình** ra Excel `.xlsx` và đồng bộ Google Sheets bằng một nút bấm (mục 3.8); chỉ trong phạm vi nhóm mình quản lý.

### 3.4. Thành viên (member)

1. [Mới] Đăng nhập bằng mã sinh viên; lần đầu bắt buộc đổi mật khẩu ngay, xác thực bằng mã gửi qua Gmail của sinh viên (mục 3.6.2), đổi xong mới vào được hệ thống.
2. [Có] Xem công việc được giao, cập nhật tiến độ %, nộp bài kèm tệp, bình luận, xem hoạt động nhóm.
3. [Mới] Nộp tệp ngay trong công việc; tải phiên bản mới cho tài liệu nhóm trong ngữ cảnh dự án.
4. [Mới] Nhắn tin cho giảng viên trong dự án; nhận tin giảng viên gửi cả nhóm real-time.
5. [Mới] Xem nhiệm vụ trưởng nhóm giao cho mình (mã nhiệm vụ, trọng số %, hạn nộp và thời gian còn lại) và tài liệu/dữ liệu đính kèm trong group.
6. [Mới] Làm và **nộp phần việc của mình** kèm tệp trước hạn trưởng nhóm đặt; nộp lại tạo phiên bản mới; xem phần trăm/điểm trưởng nhóm đã đánh giá cho mình kèm lý do và lịch sử thay đổi; không đồng ý thì khiếu nại qua tin nhắn N–1 cho giảng viên (mục 3.7.5).

### 3.5. Quy tắc nghiệp vụ chung

- Sinh viên chỉ xem lớp/nhóm mình thuộc về; thành viên lớp nhưng khác nhóm không xem được tài liệu nhóm khác.
- Giảng viên chỉ xem lớp học phần do mình phụ trách; giảng viên lớp khác không xem được. Quyền xét theo phân công từng khóa/lớp tại thời điểm thao tác, không cố định theo người: được phân công khóa K11 năm nay không tự có quyền ở khóa/lớp năm sau nếu chưa được phân công.
- Tin nhắn: giảng viên/admin thấy mọi tin của dự án; thành viên chỉ thấy tin gửi cả nhóm và tin của chính mình. Ràng buộc này đã ép ở schema bằng CHECK, API và socket phải áp dụng thêm kiểm tra thành viên.
- Tiến độ nhóm là phần trăm (trung bình tiến độ công việc, tỉ lệ đã duyệt, số quá hạn). Đánh giá hoàn thành theo phần trăm quy điểm thang 10 theo mục 3.7 do **trưởng nhóm quyết định và đánh giá**; giảng viên chỉ xem tiến độ/trạng thái và nhắn tin, không đăng bài, không chốt điểm trong luồng chính. Điểm trong hệ thống là điểm tham khảo, không thay sổ điểm chính thức.
- Mọi hành động quan trọng ghi nhật ký hoạt động (ai, làm gì, ở nhóm/dự án nào, lúc nào).

### 3.6. Đề xuất phương án cấp tài khoản ổn định hơn (không làm nguyên văn ý ban đầu)

Thắng yêu cầu rõ: đừng vội làm theo ý kiến của Thắng nguyên văn, phải đề xuất phương hướng ổn định hơn. Mục này ghi thẳng rủi ro và phương án thay thế để Thắng duyệt.

#### 3.6.1. Rủi ro của mật khẩu mặc định bằng Gmail / mã sinh viên

- **Ai biết mã sinh viên cũng đoán được mật khẩu**: mã sinh viên thường công khai trong lớp (danh sách lớp, phiếu chấm, file Excel nhóm), Gmail giảng viên cũng dễ biết. Mật khẩu mặc định bằng chính tên đăng nhập tức là tài khoản coi như không có mật khẩu cho tới khi chủ tài khoản đăng nhập lần đầu và đổi.
- **Cửa sổ tấn công dài**: sinh viên chưa đăng nhập lần nào thì tài khoản nằm nguyên với mật khẩu đoán được hàng tuần/hàng tháng; kẻ khác vào trước, đổi mật khẩu, chủ thật bị khóa ngoài và dữ liệu nhóm bị xem/sửa thay.
- **Nhập Excel hàng loạt dễ sai âm thầm**: trùng mã sinh viên/email, thiếu cột, sai định dạng, dòng trống, mã có khoảng trắng; nếu ghi thẳng vào database không xem trước thì tạo tài khoản rác, ghi đè tài khoản cũ, hoặc sinh viên không đăng nhập được mà không biết dòng nào lỗi.
- **Nhập lại file cũ nguy hiểm**: nếu nhập lại cùng file Excel mà hệ thống đặt lại mật khẩu mặc định, tài khoản đã đổi mật khẩu sẽ bị quay về mật khẩu đoán được.

#### 3.6.2. Biện pháp bắt buộc kèm theo, bất kể chọn phương án nào

1. **Bắt buộc đổi mật khẩu lần đầu, xác thực bằng mã gửi qua Gmail (Thắng chốt 18/12/2026 cho sinh viên)**: `must_change_password` đã có trong schema. Luồng: sinh viên đăng nhập lần đầu bằng mã sinh viên với mật khẩu mặc định → hệ thống **chặn vào hệ thống** (chưa cấp phiên dùng bình thường, chỉ cho ở màn đổi mật khẩu). Nguồn Gmail nhận mã có hai khả năng (Thắng làm rõ 18/12/2026): sinh viên **tự nhập Gmail của chính mình** ở màn này để nhận mã, không nhất thiết có sẵn trong Excel. **Đề xuất gộp cả hai:** nếu hồ sơ đã có Gmail (cột Gmail không bắt buộc trong file Excel, mục 3.1) thì gửi **mã xác thực 6 số** vào Gmail đó và chỉ hiện dạng che một phần (ví dụ `da***@gmail.com`) để sinh viên biết mở hộp thư nào, không cho sửa tại chỗ; nếu hồ sơ chưa có Gmail thì sinh viên tự nhập Gmail, hệ thống gửi mã vào đó, nhập đúng mã thì **lưu Gmail đó vào hồ sơ** (đánh dấu đã xác thực) rồi mới cho đặt mật khẩu mới. Cách này vừa không bắt Excel phải đủ Gmail, vừa tránh sinh viên nhập Gmail của người khác khi trường đã có Gmail chuẩn. → mã hết hạn ngắn, đề xuất **10 phút** → nhập đúng mã mới được đặt mật khẩu mới → mật khẩu mới không được trùng mã sinh viên (và không trùng tên đăng nhập/Gmail) → đổi xong mới vào được hệ thống, `must_change_password` tắt. Nhập sai mã nhiều lần (đề xuất 5 lần) thì khóa tạm luồng đổi và vô hiệu mã đó; nút gửi lại mã có giới hạn (đề xuất tối đa 3 lần gửi trong 30 phút, cách nhau ít nhất 60 giây) để tránh spam Gmail. Đề xuất áp dụng tương tự cho giảng viên lần đầu (mã gửi về chính Gmail đăng nhập). Yêu cầu kỹ thuật: cấu hình gửi email SMTP trong `.env` (máy chủ, cổng, tài khoản gửi, mật khẩu ứng dụng — không ghi cứng trong code, không commit); bảng lưu mã xác thực (ví dụ `password_change_codes`: user_id, mã lưu dạng **băm** không lưu mã rõ, thời điểm hết hạn, số lần thử, thời điểm dùng/hủy, thời điểm tạo); mã dùng một lần, mã mới phát hành thì mã cũ hết hiệu lực; ghi nhật ký gửi/nhập sai/đổi thành công.
2. **Khóa tạm sau nhiều lần đăng nhập sai** (ví dụ 5 lần sai khóa 15 phút, tăng dần), ghi nhật ký đăng nhập thất bại; thông báo lỗi không tiết lộ tài khoản có tồn tại hay không.
3. **Nhật ký cấp tài khoản**: ai cấp, cấp cho ai, từng người hay hàng loạt từ file nào, lúc nào, kết quả từng dòng; admin tra cứu được khi có tranh chấp.
4. **Nhập Excel có xem trước và báo cáo lỗi từng dòng**: tải file lên → hệ thống kiểm tra trùng mã sinh viên/email (trong file và trong database), thiếu/sai định dạng → hiện bảng xem trước phân loại tạo mới / đã tồn tại / lỗi, admin xác nhận mới ghi. Có **mẫu Excel chuẩn** tải về (cột sinh viên: mã sinh viên, họ tên, Gmail (không bắt buộc — có thì dùng để gửi mã xác thực lần đầu, không có thì sinh viên tự nhập Gmail của mình ở màn đổi mật khẩu, mục 3.6.2), lớp/khóa; với giảng viên: Gmail, họ tên). Gmail có ghi mà sai định dạng là lỗi dòng; thiếu Gmail không phải lỗi.
5. **Không ghi đè khi nhập lại**: tài khoản đã tồn tại, nhất là đã đổi mật khẩu, thì bỏ qua và báo cáo, không đặt lại mật khẩu mặc định; muốn đặt lại phải dùng chức năng đặt lại mật khẩu riêng, có xác nhận và ghi nhật ký.
6. Mật khẩu mặc định/tạm chỉ hiện một lần cho admin khi cấp (nếu sinh ngẫu nhiên), không lưu dạng rõ, không ghi vào log; trong database chỉ lưu bản băm scrypt như hiện tại.

#### 3.6.3. Ba phương án triển khai

| Phương án | Cách làm | Ưu điểm | Nhược điểm |
|---|---|---|---|
| **A. Nhanh theo ý Thắng** | Mật khẩu mặc định = Gmail (giảng viên) / mã sinh viên (sinh viên hàng loạt), kèm biện pháp mục 3.6.2 | Dễ nhớ, dễ hướng dẫn, cấp hàng loạt không cần phát mật khẩu riêng | Rủi ro cao nhất trong cửa sổ trước lần đăng nhập đầu; ai biết mã cũng vào được nếu sinh viên chậm đổi |
| **B. Cân bằng (khuyến nghị)** | Mật khẩu tạm **ngẫu nhiên** sinh riêng từng tài khoản (hoặc mã kích hoạt một lần hết hạn sau 7 ngày), admin xuất danh sách bàn giao; bắt buộc đổi lần đầu; kèm toàn bộ mục 3.6.2 | Đoán không được, vẫn cấp hàng loạt bằng Excel, chi phí vận hành thấp, truy vết rõ | Admin phải bàn giao danh sách mật khẩu tạm cẩn thận; sinh viên làm mất phải nhờ đặt lại |
| **C. Chặt chẽ** | Như B cộng thêm: gửi mã kích hoạt qua email trường/Gmail, xác thực hai lớp cho admin/giảng viên, khóa tài khoản chưa kích hoạt sau hạn | An toàn cao nhất, phù hợp khi đưa lên mạng thật cho nhiều lớp | Cần hạ tầng gửi email, thêm bước cho người dùng, triển khai lâu hơn |

**Khuyến nghị: phương án B** cho giai đoạn này (chạy trong trường/mạng nội bộ, cấp hàng loạt thường xuyên), thiết kế sẵn đường nâng lên C khi hệ thống đưa ra Internet. Phương án A chỉ nên dùng tạm trong buổi cấp phát có giám sát và ép đổi ngay tại chỗ.

**Hướng đã chốt cho sinh viên (Thắng, 18/12/2026):** mật khẩu mặc định ban đầu bằng mã sinh viên khi cấp hàng loạt, nhưng lần đăng nhập đầu bắt buộc đổi mật khẩu ngay và phải xác thực bằng mã 6 số gửi qua Gmail của sinh viên (mục 3.6.2). Cách này nằm giữa phương án B và C: vẫn cấp hàng loạt dễ như A, nhưng kẻ biết mã sinh viên mà không cầm Gmail của sinh viên thì không hoàn tất được lần đổi đầu, và chủ thật nhận được mã lạ trong Gmail nên phát hiện được. Điều kiện tiên quyết: hệ thống phải gửi được email (SMTP trong `.env`); Gmail nhận mã lấy từ hồ sơ nếu Excel đã có (hiện che một phần), chưa có thì sinh viên tự nhập Gmail của mình và lưu vào hồ sơ sau khi xác thực (mục 3.6.2). Áp dụng tương tự cho giảng viên là đề xuất chờ Thắng duyệt.

#### 3.6.4. Phân quyền theo chuỗi đã chốt: ai tạo gì?

Thắng chốt 18/12/2026, áp dụng nhất quán toàn tài liệu:

- **Admin — quản lý cao nhất**: tạo **khoa**, tạo **khóa thuộc khoa** (K11, K12...), tạo **tài khoản** (giảng viên, sinh viên; từng người hoặc hàng loạt bằng Excel) và **phân công giảng viên phụ trách vào đúng khóa/lớp**. Admin không tạo lớp, không tạo group, không giao bài trong luồng chính; tạo lớp hộ thì phải chỉ định giảng viên phụ trách và hệ thống ghi phân công khóa kèm theo.
- **Giảng viên**: tạo **lớp học phần của mình trong khóa được phân công** (học theo tín chỉ, không lớp hành chính), thêm **trưởng nhóm** vào lớp mình phụ trách, xem tiến độ phần trăm/trạng thái các nhóm của lớp đó, nhắn tin 1–N/N–1, xuất bảng điểm lớp mình (mục 3.8). Giảng viên không tạo/đăng bài tập, không đặt hạn, không chốt điểm trong luồng chính.
- **Trưởng nhóm**: tạo **group của nhóm mình**, thêm thành viên, tạo bài tập/nhiệm vụ, chia việc rõ người, đặt giới hạn thời gian/hạn nộp, chấm phần trăm quy thang 10, xuất bảng điểm nhóm mình (mục 3.7, 3.8).
- **Thành viên**: làm và nộp phần việc được giao, xem phần trăm/điểm của mình, khiếu nại qua tin nhắn cho giảng viên.

### 3.7. Bàn giao dự án cho nhóm quản lý: chia nhiệm vụ, nộp phần việc và đánh giá phần trăm quy điểm 10 (Thắng đính chính 18/12/2026)

**Đính chính quan trọng:** giảng viên tạo/đăng bài tập là **không cần nữa**. Dự án được bàn giao về cho nhóm quản lý; **trưởng nhóm là người quyết định** trong phạm vi nhóm — chia nhiệm vụ, đặt giới hạn thời gian/hạn nộp, đánh giá phần trăm. Giảng viên chỉ xem tiến độ phần trăm, trạng thái các nhóm và nhắn tin 1–N/N–1. Tên gọi trong sản phẩm giữ tiếng Việt nghiệp vụ: Nhiệm vụ, Bài nộp, Đánh giá; không bê tên/thuật ngữ của sản phẩm lớp học trực tuyến khác vào DATAHUB.

#### 3.7.1. Bàn giao dự án cho nhóm; vai trò giảng viên

1. Giảng viên tạo lớp, thêm trưởng nhóm vào lớp; từ đó dự án/nhóm do trưởng nhóm quản lý: trưởng nhóm tạo group, thêm thành viên, tải dữ liệu/phần việc cần làm lên, chia nhiệm vụ và đặt hạn.
2. Giảng viên xem chỉ đọc: tiến độ phần trăm từng nhóm, trạng thái nhiệm vụ/bài nộp (chưa nộp/đã nộp/đúng hạn/trễ hạn), phần trăm và điểm quy đổi do trưởng nhóm đánh giá, lịch sử thay đổi; tải tài liệu về được, không sửa/tải lên thay sinh viên, không đặt hạn, không chốt điểm.
3. **Tùy chọn ngoài luồng chính, mặc định tắt, cần Thắng duyệt riêng:** cho phép giảng viên can thiệp khi có khiếu nại (gia hạn, chỉnh phần trăm kèm lý do, ghi nhật ký). Chưa được duyệt thì không xây quyền này; đường xử lý khiếu nại mặc định là tin nhắn N–1 của thành viên gửi giảng viên, giảng viên trao đổi lại với nhóm qua tin 1–N, trưởng nhóm tự điều chỉnh và hệ thống ghi lịch sử.

#### 3.7.2. Trưởng nhóm tạo group, chia nhiệm vụ rõ người

1. Trưởng nhóm tạo **group của nhóm mình** trong lớp, tải dữ liệu/phần việc cần làm lên group.
2. **Bắt buộc chia nhiệm vụ rõ của ai**: mỗi nhiệm vụ có **mã nhiệm vụ** (duy nhất trong nhóm/dự án, ví dụ `NV01`, `NV02`… do hệ thống sinh hoặc trưởng nhóm đặt theo quy tắc), tên/mô tả phần việc, **mã sinh viên người phụ trách** (chọn từ thành viên nhóm, hiển thị kèm họ tên), **hạn nộp/giới hạn thời gian do trưởng nhóm đặt**, **trọng số phần trăm** của nhiệm vụ trong tổng phần việc của nhóm. Trưởng nhóm sửa/gia hạn nhiệm vụ được; mọi thay đổi hạn ghi nhật ký (ai sửa, từ hạn nào sang hạn nào, lúc nào) để tránh tranh cãi đúng hạn/trễ hạn.
3. **Tổng trọng số các nhiệm vụ của một nhóm cho một dự án = 100%**; hệ thống kiểm tra và cảnh báo khi tổng khác 100%, không cho chốt đánh giá khi tổng chưa bằng 100%.
4. Một nhiệm vụ một người phụ trách chính; người hỗ trợ (nếu có) ghi riêng, không chia phần trăm cho người hỗ trợ để tránh rối công thức. Đổi người phụ trách/trọng số sau khi đã có bài nộp phải ghi lịch sử.

#### 3.7.3. Nộp phần việc

1. Thành viên nộp phần việc ngay trong nhiệm vụ được giao: tệp đính kèm + ghi chú nộp; **nộp lại tạo phiên bản mới**, giữ toàn bộ lịch sử phiên bản kèm **thời gian nộp từng bản** (giờ máy chủ), người nộp, dung lượng, mã băm tệp.
2. Trạng thái bài nộp: chưa nộp / đã nộp đúng hạn / đã nộp trễ hạn / trưởng nhóm yêu cầu nộp lại. Bản nộp được tính là bản mới nhất trước khi trưởng nhóm chốt đánh giá; sau khi chốt, nộp lại phải được trưởng nhóm mở lại (ghi nhật ký).
3. Trưởng nhóm xem bảng nộp theo nhiệm vụ/thành viên, lọc chưa nộp/trễ hạn, mở từng bản nộp và lịch sử phiên bản. Giảng viên xem cùng bảng ở chế độ chỉ đọc theo lớp của mình.

#### 3.7.4. Hạn nộp và nộp trễ — trưởng nhóm đặt, cần Thắng chốt chính sách

- Hạn nộp/giới hạn thời gian do **trưởng nhóm đặt** cho từng nhiệm vụ (mục 3.7.2); sửa/gia hạn ghi nhật ký.
- **Đề xuất mặc định: quá hạn vẫn nộp được nhưng đánh dấu trễ hạn rõ ràng** (số phút/giờ trễ), trưởng nhóm quyết định trừ phần trăm hay không khi đánh giá, ghi rõ lý do. Cách này tránh thành viên mất trắng vì lỗi mạng/tệp ở phút cuối và có dữ kiện để xử lý công bằng.
- Lựa chọn thay thế: **khóa cứng sau hạn** (không nộp được nữa) khi cần nghiêm; hoặc khóa cứng sau một khoảng ân hạn (ví dụ 30 phút) rồi mới khóa. Chính sách chọn theo từng nhiệm vụ khi trưởng nhóm tạo nhiệm vụ (mặc định: nộp trễ có đánh dấu) hay cố định toàn hệ thống — cần Thắng chốt (mục 10.2); hệ thống không tự trừ điểm trễ nếu trưởng nhóm chưa đặt quy tắc trừ.

#### 3.7.5. Đánh giá phần trăm và quy điểm thang 10 — công thức đề xuất

Nguyên tắc: **phần trăm là mức hoàn thành phần việc được giao; điểm = phần trăm × 10 / 100**. Ví dụ hoàn thành 80% → 8,0 điểm.

1. **Phần trăm từng nhiệm vụ** `p_i` (0–100%): mức hoàn thành nhiệm vụ i, do **trưởng nhóm đánh giá và quyết định** kèm minh chứng (bản nộp) và lý do. Giảng viên không chốt điểm trong luồng chính; tính minh bạch thay cho chốt duyệt: nhật ký đầy đủ, thành viên xem được phần trăm của mình, khiếu nại qua tin nhắn cho giảng viên (điểm 4 dưới đây).
2. **Điểm nhóm** (thang 10) = `Σ (trọng số_i × p_i) / 1000` với trọng số_i tính theo % và tổng trọng số = 100%. Ví dụ nhóm có 3 nhiệm vụ trọng số 50/30/20, hoàn thành 100/80/50% → phần trăm nhóm = 50×100% + 30×80% + 20×50% = 84% → **8,4 điểm**.
3. **Điểm cá nhân** (thang 10) tính riêng từ các nhiệm vụ người đó phụ trách: phần trăm cá nhân = `Σ (trọng số_i × p_i) / Σ trọng số_i` trên các nhiệm vụ của người đó, điểm cá nhân = phần trăm cá nhân / 10. Ví dụ một sinh viên phụ trách nhiệm vụ trọng số 30% và hoàn thành 80% phần của mình → 8,0 điểm cá nhân, dù điểm nhóm có thể khác. Sinh viên không được giao nhiệm vụ nào thì hiện "chưa được giao việc", không tự cho 0 hay 10.
4. **Ai đánh giá phần trăm**: trưởng nhóm đánh giá `p_i` + minh chứng + lý do và chốt trong phạm vi nhóm; phần trăm và điểm hiện cho thành viên sau khi chốt. Thành viên xem được phần trăm/điểm của mình và của nhóm, kèm lịch sử thay đổi; không tự sửa được. **Khiếu nại**: thành viên không đồng ý thì nhắn tin N–1 cho giảng viên (chỉ giảng viên nhận); giảng viên xem nhật ký/minh chứng và trao đổi với nhóm qua tin 1–N; trưởng nhóm điều chỉnh lại nếu cần, mọi điều chỉnh ghi lịch sử. Giảng viên tự chỉnh phần trăm chỉ khi tùy chọn can thiệp mục 3.7.1 được Thắng duyệt và bật.
5. **Nộp đúng hạn/trễ hạn ảnh hưởng thế nào**: trạng thái đúng hạn/trễ hạn hiển thị kèm bài nộp; mức trừ (nếu có) do trưởng nhóm đặt theo nhiệm vụ hoặc quyết khi đánh giá, ghi rõ lý do; hệ thống lưu cả phần trăm trước trừ và sau trừ để tra cứu.
6. **Lịch sử thay đổi phần trăm (nhật ký minh bạch)**: mọi lần đánh giá/chốt/chỉnh phần trăm, đổi trọng số, đổi hạn lưu người thực hiện, giá trị cũ → mới, lý do, thời gian; không ghi đè mất dấu. Chốt lại sau khi đã công bố phải ghi lý do. Nhật ký này là căn cứ xử lý khiếu nại thiên vị.
7. Làm tròn điểm: đề xuất 1 chữ số thập phân (8,4), phần trăm nguyên; quy tắc làm tròn ghi cố định trong hệ thống, không làm tròn tùy tiện từng nơi.

### 3.8. Bảng điểm: xuất Excel và đồng bộ Google Sheets một nút bấm (Thắng chốt 18/12/2026)

Yêu cầu của Thắng: bảng điểm quy ra từ phần trăm phải xuất được sang Excel; đồng thời tích hợp Google Sheets theo kiểu quen thuộc của biểu mẫu trực tuyến — bấm một nút là tạo/đồng bộ bảng tính ngay, **không cần dán link**. Thứ tự đề xuất ổn định: **làm Excel trước, Google Sheets ở giai đoạn sau** vì Sheets cần kết nối tài khoản Google qua OAuth và cấp quyền truy cập.

#### 3.8.1. Xuất Excel `.xlsx` (làm trước)

1. Sinh file phía máy chủ, phạm vi chọn được: theo **lớp** (giảng viên lớp đó, admin), theo **nhóm** (trưởng nhóm nhóm mình, giảng viên lớp chứa nhóm), theo **bài tập/nhiệm vụ**. Thành viên không xuất bảng điểm toàn nhóm/lớp.
2. Cột tối thiểu: mã sinh viên, họ tên, lớp, nhóm, mã nhiệm vụ/bài tập, tên nhiệm vụ, trọng số %, phần trăm hoàn thành, điểm thang 10, trạng thái nộp (chưa nộp/đúng hạn/trễ hạn + số phút trễ), thời gian nộp bản mới nhất, người đánh giá, thời điểm đánh giá. Kèm dòng tổng/điểm nhóm và điểm cá nhân theo công thức mục 3.7.5; tiêu đề, bộ lọc, cố định hàng đầu, độ rộng cột đọc được ngay.
3. Dữ liệu lấy tại thời điểm xuất từ database, kiểm tra quyền phía máy chủ theo phạm vi; tên file chứa lớp/nhóm và ngày xuất; ghi nhật ký ai xuất phạm vi nào lúc nào.

#### 3.8.2. Đồng bộ Google Sheets một nút bấm (giai đoạn sau)

1. **Kết nối một lần qua OAuth**: người dùng (giảng viên hoặc trưởng nhóm) bấm "Kết nối Google", đăng nhập và cấp quyền tạo/ghi bảng tính; hệ thống lưu refresh token dạng mã hóa phía máy chủ, không lưu mật khẩu Google, có nút ngắt kết nối. Phạm vi quyền xin tối thiểu cần cho tạo và ghi bảng tính.
2. **Một nút bấm tạo/đồng bộ, không dán link**: lần đầu bấm "Đồng bộ Google Sheets" ở phạm vi lớp/nhóm, hệ thống tự tạo bảng tính mới trên tài khoản Google đã kết nối, ghi toàn bộ bảng điểm, lưu `spreadsheet_id` gắn với lớp/nhóm đó và hiện nút mở bảng tính. Các lần sau bấm cùng nút là đồng bộ lại vào đúng bảng tính đó.
3. **Đồng bộ một chiều hệ thống → Sheets**: DATAHUB là nguồn đúng duy nhất; sửa tay trên Sheets không ghi ngược vào hệ thống (tránh lệch điểm và mất nhật ký đánh giá). Mỗi lần đồng bộ ghi đè vùng dữ liệu bảng điểm theo cấu trúc cố định, giữ nguyên định dạng tiêu đề/cột; ghi rõ thời điểm đồng bộ trên bảng tính.
4. Giao diện hiện **trạng thái lần đồng bộ cuối** (thành công/thất bại, thời gian, người bấm) và **nhật ký lỗi** đồng bộ (hết hạn quyền, bảng tính bị xóa/không còn quyền, lỗi mạng) kèm nút thử lại; mất quyền thì yêu cầu kết nối lại, không âm thầm tạo bảng tính mới trùng lặp. Nếu bảng tính cũ bị xóa, hỏi xác nhận trước khi tạo bảng mới và cập nhật `spreadsheet_id`.
5. Quyền đồng bộ theo đúng phạm vi xuất Excel ở mục 3.8.1; bảng tính tạo trên tài khoản của người kết nối, chia sẻ cho người khác do chủ tài khoản quyết định trên Google, hệ thống không tự chia sẻ công khai.

---

## 4. Yêu cầu phi chức năng

### 4.1. Bảo mật

- JWT HS256, `JWT_SECRET` bắt buộc trong `.env` (≥ 32 ký tự, thiếu thì máy chủ dừng báo lỗi); refresh token cookie httpOnly, SameSite=Lax, Secure khi production, chỉ lưu hash, xoay vòng và thu hồi được.
- Mật khẩu băm một chiều scrypt có muối; mật khẩu mặc định/tạm bắt buộc đổi lần đầu, sinh viên đổi lần đầu phải xác thực bằng mã 6 số gửi qua Gmail (hết hạn 10 phút, lưu dạng băm, sai nhiều lần khóa tạm, gửi lại có giới hạn — mục 3.6.2), mật khẩu mới không trùng tên đăng nhập/mã sinh viên; khóa tạm sau nhiều lần đăng nhập sai; nhật ký cấp tài khoản và đăng nhập thất bại; không ghi mật khẩu/mã xác thực dạng rõ vào log/file; thông tin SMTP chỉ để trong `.env` (chi tiết mục 3.6).
- Phân quyền phía máy chủ cho mọi API và mọi kết nối socket (xác thực JWT khi bắt tay, kiểm tra quyền dự án trước khi vào phòng/nhận tin).
- Tải tệp: kiểm tra định dạng/dung lượng theo chính sách, lưu tên ngẫu nhiên phía máy chủ, SHA-256 để kiểm tra toàn vẹn; tải xuống kiểm tra quyền theo nhóm/dự án.
- Không token trong localStorage; không lộ thông tin kỹ thuật (đường dẫn, SHA đầy đủ) ở nơi không cần.

### 4.2. Hiệu năng và quy mô

- Quy mô mục tiêu giai đoạn này: một trường, vài chục lớp, mỗi lớp vài chục sinh viên, vài trăm người dùng đồng thời ở mức vừa. PostgreSQL connection pool; chỉ mục khóa ngoại đã có trong schema.
- Danh sách dài (nhật ký, kho lưu trữ, thành viên) có phân trang hoặc tải thêm; không tải toàn bộ rồi lọc ở trình duyệt.
- Tin nhắn real-time qua Socket.IO theo phòng dự án; mất kết nối tự nối lại và đồng bộ tin chưa đọc.

### 4.3. Độ tin cậy và vận hành

- Schema idempotent, khởi động lại không lỗi, không mất dữ liệu; sao lưu database định kỳ và thử khôi phục (quy trình ghi trong README).
- Lỗi API trả thông báo tiếng Việt rõ ràng; giao diện phân biệt lỗi/trống/đang tải, có nút thử lại.
- `GET /api/health` để kiểm tra nhanh máy chủ và database.

### 4.4. Khả năng sử dụng và tiếp cận

- Giao diện tiếng Việt, thuật ngữ nghiệp vụ nhất quán (Khóa, Lớp, Nhóm, Dự án, Công việc, Tài liệu, Phiên bản).
- Đạt mức tiếp cận cơ bản: focus bàn phím nhìn thấy, vùng bấm ≥ 40px (44px cảm ứng), tương phản chữ đạt AA, trạng thái không chỉ dựa vào màu, modal có Escape/focus trap/trả focus.
- Responsive ba khổ kiểm chứng: 375px (điện thoại), 768px (máy tính bảng), 1366px (máy tính).

### 4.5. Khả năng bảo trì

- Design token + component dùng chung (Button, Input, Select, Badge, EmptyState, Skeleton, Table) để màn hình mới nhất quán ngay từ đầu.
- API theo tài nguyên phân cấp (`/api/courses`, `/api/classes/:id/groups`, ...) kèm kiểm tra quyền tập trung, tránh lặp logic phân quyền từng route.
- Tài liệu đi kèm code: README (cài đặt/chạy), tài liệu này (SDLC), `CHUC-NANG-HE-THONG.md`, `DE-XUAT-GIAO-DIEN.md` cập nhật theo từng giai đoạn.

---

## 5. Thiết kế giao diện

### 5.1. Định hướng tổ chức (tinh thần hệ quản lý học tập, không dùng thuật ngữ của nó)

Người dùng luôn biết ba điều: **mình đang ở đâu trong phân cấp, mình được làm gì ở đó, bước tiếp theo là gì**. Mọi màn hình đều gắn với một ngữ cảnh phân cấp cụ thể thay vì danh sách phẳng toàn hệ thống.

```text
Khoa (admin tạo)
└── Khóa K11, K12... (admin tạo, phân công giảng viên phụ trách)
    └── Lớp học phần/môn học (giảng viên phụ trách tạo trong khóa được phân công; không lớp hành chính)
        └── Nhóm (trưởng nhóm điều hành)
            └── Dự án
                ├── Công việc → nộp tệp, bình luận, tiến độ %
                └── Tài liệu → Phiên bản (v1, v2, bản chính thức)
```

### 5.2. Khung chung (layout)

- **Sidebar trái theo vai trò**: mục điều hướng thay đổi theo vai trò và ngữ cảnh. Ví dụ giảng viên thấy: Tổng quan, Lớp học phần của tôi, Tin nhắn, Kho tài liệu, Nhật ký; sinh viên thấy: Tổng quan, Nhóm của tôi, Công việc của tôi, Tài liệu, Tin nhắn; admin thấy thêm: Khoa, Khóa, Tài khoản, Quản trị hệ thống. Mục không có quyền thì không hiện (như hiện tại với Quản trị và Tải tệp).
- **Panel đóng/mở được — đã triển khai 18/12/2026** (Thắng chốt cùng ngày; chờ kiểm chứng máy thật): sidebar/panel thu gọn–mở rộng được, giao diện ổn định không nhảy layout khi đóng/mở, nhớ trạng thái người dùng đã chọn (reload giữ nguyên), dùng được trên mobile (mở dạng overlay/drawer). Tiêu chí nghiệm thu: đóng/mở mượt; nội dung chính không nhảy vị trí/kích thước đột ngột; tải lại trang giữ đúng trạng thái đã chọn; trên mobile panel mở dạng overlay/drawer, đóng được và không che mất thao tác chính.
- **Menu gọn theo vai trò (đã triển khai 18/12/2026)**: admin chỉ Tổng quan tối thiểu + Khoa, khóa & tài khoản (gồm phân công), ẩn hẳn nhiệm vụ/dự án/tài liệu; giảng viên Lớp học phần/Tiến độ/Giao bài tập/Tin nhắn (tạo nhiệm vụ chỉ khi giao bài tập); trưởng nhóm Lớp & nhóm/Nhóm/Nhiệm vụ/Tài liệu/Điểm của mình; thành viên Nhóm/Nhiệm vụ/Tài liệu/Điểm của mình. Ẩn menu chỉ là giao diện, máy chủ vẫn chặn quyền theo vai trò/phạm vi.
- **Breadcrumb theo ngữ cảnh** trên thanh trên cùng: `DATAHUB / Khoa Công nghệ thông tin / Khóa K11 / Lớp học phần Quản lý toán rời rạc / Nhóm 4 / Dự án Website bán hàng / Công việc Thiết kế CSDL`. Mỗi cấp bấm được để quay lại đúng cấp đó; cấp hiện tại in đậm. Thay cho breadcrumb một cấp hiện tại (`DATAHUB / Tên màn hình`).
- **Thanh trên cùng**: nút menu (điện thoại), breadcrumb, tìm kiếm trong phạm vi được phép, chuông tin nhắn chưa đọc (khi có nhắn tin real-time), avatar + vai trò. Bỏ nút "Tải tệp lên" toàn cục khi tải tệp đã vào ngữ cảnh.
- **Vùng nội dung**: tiêu đề H1 đứng một mình (không dòng mô tả nhỏ), hành động chính ở góc phải cùng hàng tiêu đề, nội dung chính ngay bên dưới; chiều rộng tối đa thống nhất.
- **Điện thoại**: sidebar thành drawer có focus trap/Escape; breadcrumb rút gọn còn cấp cha + cấp hiện tại; bảng chuyển dạng card hoặc cuộn ngang có cột thao tác cố định.

### 5.3. Điều hướng theo phân cấp

- Từ danh sách cấp trên bấm vào một mục là xuống cấp dưới kèm ngữ cảnh (lớp → nhóm → dự án → công việc/tài liệu); bộ lọc của màn cấp dưới tự khóa theo ngữ cảnh, không bắt chọn lại.
- Tab trong màn chi tiết thay cho nhảy màn rời: Dự án có tab Công việc / Tài liệu / Tin nhắn / Thành viên / Hoạt động; Lớp có tab Nhóm / Sinh viên / Hoạt động; Tài liệu có tab Phiên bản / So sánh.
- Trạng thái điều hướng giữ được khi tải lại trang ở mức tối thiểu (cấp hiện tại + tab), để chia sẻ/gửi link nội bộ và không mất chỗ khi refresh.
- Hành động tạo mới luôn ở đúng cấp: tạo lớp học phần ở màn Lớp học phần của tôi, tạo nhóm trong lớp, tạo dự án trong nhóm, nộp tệp trong công việc.

### 5.4. Màn hình chính

1. **Đăng nhập**: chia rõ ba chế độ **Admin / Giảng viên / Sinh viên** bằng tab (Thắng chốt 18/12/2026) để biết ai đang đăng nhập; admin/giảng viên nhập Gmail, sinh viên nhập mã sinh viên; giao diện gửi `expectedRole`, máy chủ kiểm tra vai trò thật khớp chế độ đã chọn, sai chế độ báo rõ và không cấp phiên. Nút hiện/ẩn mật khẩu, `autocomplete` đúng chuẩn. Đăng ký công khai đã bỏ. Lần đầu đăng nhập bằng mật khẩu mặc định: hệ thống chặn vào hệ thống, chuyển thẳng sang màn đổi mật khẩu có bước nhập mã xác thực 6 số đã gửi qua Gmail (hiện Gmail dạng che một phần, đếm ngược hết hạn mã, nút gửi lại có giới hạn), nhập đúng mã và đặt mật khẩu mới không trùng mã sinh viên xong mới vào hệ thống.
2. **Tổng quan theo vai trò** (admin đã sửa 18/12/2026 theo phản ánh của Thắng): admin đăng nhập vào thẳng màn Khoa, khóa & tài khoản; mục Tổng quan của admin chỉ gồm số khoa, số khóa, tài khoản giảng viên, tài khoản sinh viên, tài khoản chưa đổi mật khẩu lần đầu, phân công giảng viên (kèm số khóa chưa có giảng viên) — bỏ hẳn KPI tổng dự án/thành viên/nhiệm vụ/tài liệu/phiên bản/quá hạn khỏi admin vì admin chỉ quản lý khoa, khóa, tài khoản. Giảng viên/sinh viên giữ tổng quan dự án, nhiệm vụ, tài liệu theo phạm vi của họ.
3. **Khóa** (admin): bảng khóa, tạo/sửa/ẩn khóa, số lớp thuộc khóa.
4. **Tài khoản** (admin): danh sách giảng viên/sinh viên, tạo giảng viên, cấp hàng loạt sinh viên kèm báo cáo từng dòng, đặt lại mật khẩu, khóa/mở có xác nhận.
5. **Lớp học phần của tôi** (giảng viên): thẻ lớp học phần (kèm khóa/khoa) hiện số nhóm, số sinh viên, tiến độ trung bình %; nút tạo lớp học phần trong khóa được phân công; trạng thái trống có nút tạo lớp đầu tiên.
6. **Chi tiết lớp**: tab Nhóm (bảng tiến độ % từng nhóm, tỉ lệ đã duyệt, quá hạn, hoạt động gần đây), tab Sinh viên (thêm trưởng nhóm theo mã sinh viên, quản lý thành viên), tab Hoạt động.
7. **Nhóm của tôi / Chi tiết nhóm**: dự án của nhóm, thành viên, tiến độ %; trưởng nhóm thêm thành viên tại đây.
8. **Chi tiết dự án**: tab Công việc (danh sách có badge ưu tiên, thanh tiến độ, nhãn quá hạn), tab Tài liệu (tải tài liệu mới tại chỗ), tab Tin nhắn (khung chat dự án 1–N/N–1), tab Thành viên, tab Hoạt động.
9. **Chi tiết công việc**: mô tả, người phụ trách, hạn, tiến độ %, nút nộp tệp tại chỗ, bình luận, duyệt/yêu cầu sửa (chỉ hiện khi đã nộp, có xác nhận).
10. **Tài liệu và phiên bản**: danh sách phiên bản, tải phiên bản mới tại chỗ, đánh dấu bản chính thức (xác nhận), khôi phục, so sánh hai bản bằng thanh chọn dính (sticky), SHA thu gọn kèm nút sao chép.
11. **Kho tài liệu**: lọc theo Lớp → Nhóm → Dự án trong phạm vi được phép, tìm kiếm, số kết quả, phân trang; không còn là danh sách phẳng toàn hệ thống.
12. **Tin nhắn**: hộp thư theo dự án, huy hiệu chưa đọc trên sidebar và chuông; giảng viên thấy mọi tin, sinh viên chỉ thấy tin cả nhóm và tin của mình — giao diện ghi rõ người nhận của từng tin ("Gửi cả nhóm" / "Chỉ giảng viên") để không hiểu nhầm.
13. **Nhiệm vụ của nhóm** (mục 3.7): thành viên thấy nhiệm vụ trưởng nhóm giao cho mình và của nhóm, hạn nộp, thời gian còn lại, trạng thái đã nộp/chưa nộp/trễ hạn. Chi tiết nhiệm vụ: mô tả phần việc, tài liệu/dữ liệu đính kèm, nút nộp phần việc tại chỗ, lịch sử phiên bản bài nộp, phần trăm/điểm trưởng nhóm đã đánh giá kèm lý do.
14. **Tiến độ và đánh giá các nhóm** (giảng viên, chỉ đọc): tiến độ phần trăm, trạng thái nộp theo nhóm/thành viên, lọc chưa nộp/trễ hạn; mở bài nộp và lịch sử thay đổi phần trăm; không có nút đăng bài, đặt hạn hay chốt điểm trong luồng chính.
15. **Chia nhiệm vụ và đánh giá trong nhóm** (trưởng nhóm): bảng nhiệm vụ mã nhiệm vụ — phần việc — mã sinh viên phụ trách — trọng số % — hạn nộp — trạng thái; cảnh báo tổng trọng số khác 100%; đánh giá phần trăm hoàn thành kèm minh chứng và lý do, xem điểm nhóm/điểm cá nhân quy đổi thang 10.
16. **Bảng điểm và xuất dữ liệu** (mục 3.8): bảng điểm theo lớp/nhóm/bài tập (mã sinh viên, họ tên, nhiệm vụ, trọng số, phần trăm, điểm 10, trạng thái nộp), nút **Xuất Excel**, nút **Đồng bộ Google Sheets** một nút bấm không dán link, nút mở bảng tính đã đồng bộ, trạng thái lần đồng bộ cuối và nhật ký lỗi; chưa kết nối Google thì hiện nút Kết nối Google (OAuth một lần), đã kết nối thì hiện tài khoản đã kết nối và nút ngắt kết nối.
17. **Nhật ký hoạt động, Đóng góp thành viên, Quản trị hệ thống**: giữ chức năng hiện có, sửa các điểm P0/P1 trong `DE-XUAT-GIAO-DIEN.md` (lỗi/trống, pending, xác nhận, phân trang, tìm kiếm/sắp xếp).

### 5.5. Design token và component dùng chung

- Khai báo token trong `src/index.css` (@theme): màu chính/thành công/cảnh báo/lỗi, bán kính bo góc, chiều cao control 40px, padding card, cỡ chữ nội dung/meta, khoảng cách section. Màu chính hiện tại blue-600 — giữ hay đổi nhận diện riêng cần Thắng chốt.
- Component dùng chung: Button (primary/secondary/danger, trạng thái pending), Input/Select (label, lỗi theo trường, focus ring), Badge trạng thái, EmptyState (hai loại: chưa có dữ liệu kèm CTA / lọc không ra kèm xóa lọc), Skeleton, Table (scope, sticky header/cột thao tác, title cho ô cắt), Modal (focus trap, Escape, trả focus), Toast/feedback gần nơi thao tác.
- Quy ước chữ: H1 một mình không dòng mô tả; chữ trong giao diện chỉ gồm tiêu đề, nhãn, nút, dữ liệu thật, lỗi rõ ràng; ngày tháng format tiếng Việt mọi nơi; số liệu `tabular-nums`.

### 5.6. Trạng thái trống / tải / lỗi

- **Đang tải**: skeleton đúng hình dạng nội dung; lọc/tải lại giữ nội dung cũ, mờ nhẹ + `aria-busy`, không nhấp nháy toàn màn.
- **Trống**: phân biệt "chưa có dữ liệu" (kèm nút tạo đầu tiên) và "lọc không ra kết quả" (kèm nút xóa lọc).
- **Lỗi**: khối lỗi riêng có nút thử lại, `role="alert"`, không hiện đồng thời trạng thái trống; lỗi form gắn theo trường và đưa focus tới trường lỗi đầu tiên.
- **Đang xử lý**: mọi nút submit/hành động disable + hiện pending, chống bấm đúp; thành công báo gần nơi thao tác hoặc toast có nút đóng.

### 5.7. Responsive

- Kiểm chứng ba khổ 375/768/1366px mỗi giai đoạn: không tràn ngang, nút header wrap, bảng có cột thao tác cố định hoặc dạng card, modal vừa màn nhỏ, vùng bấm cảm ứng ≥ 44px.

---

## 6. Thiết kế dữ liệu và phân quyền (tóm tắt)

### 6.1. Mô hình dữ liệu

Schema đầy đủ ở `server/schema.sql` (đã dựng, idempotent). Quan hệ chính:

```text
faculties 1─n courses (khóa K11, K12...)
courses n─n users(lecturer) qua course_lecturers (phân công theo từng khóa)
courses 1─n classes (lớp học phần) n─1 users(lecturer phụ trách lớp)
classes 1─n class_members n─1 users(student/leader)
classes 1─n groups 1─n group_members n─1 users
 groups 1─n projects 1─n tasks 1─n task_comments
projects 1─n file_assets 1─n file_versions
projects 1─n messages 1─n message_reads n─1 users
users 1─n refresh_tokens, users 1─n password_change_codes (mã xác thực đổi mật khẩu lần đầu, lưu dạng băm + hạn + số lần thử)
groups/projects 1─n task_assignments (nhiệm vụ trưởng nhóm chia: mã nhiệm vụ, mã sinh viên phụ trách, trọng số %, hạn nộp, chính sách trễ)
task_assignments 1─n submissions (bài nộp phần việc) 1─n submission_versions (phiên bản + thời gian nộp)
task_assignments 1─n evaluation_history (đánh giá/chỉnh phần trăm: cũ → mới, lý do, người thực hiện)
users 1─1 google_connections (OAuth Google Sheets: refresh token mã hóa, tài khoản đã kết nối)
classes/groups 1─1 sheet_syncs (spreadsheet_id theo lớp/nhóm, lần đồng bộ cuối, trạng thái, nhật ký lỗi)
activity_logs, system_settings (toàn hệ thống)
view group_progress: tiến độ % theo nhóm kèm class_id
```

- `faculties` (khoa) 1─n `courses` (khóa) qua `courses.faculty_id`; `course_lecturers` phân công giảng viên theo từng khóa (UNIQUE course_id+lecturer_id, `assigned_by` ghi admin phân công). Giảng viên chỉ tạo lớp học phần trong khóa được phân công; quyền trên lớp xét theo `classes.lecturer_id`. Không có bảng lớp hành chính.
- `users`: vai trò admin/leader/member/lecturer, `student_code` duy nhất khi có giá trị (đăng nhập sinh viên), `must_change_password`, `created_by`, `is_active`.
- `messages`: CHECK ép giảng viên/admin gửi `audience='group'`, sinh viên gửi `audience='lecturer'`; `sender_role` lưu vai trò lúc gửi.
- Nhóm cũ chưa gán lớp có `groups.class_id = NULL`, gán dần khi giảng viên nhận lớp, dữ liệu cũ không vỡ.
- Nhiệm vụ/đánh giá (mục 3.7, bảng mới cần dựng schema; không có bảng bài tập do giảng viên đăng): `task_assignments` mở rộng từ `tasks` hiện có hoặc bảng riêng gắn nhóm/dự án: mã nhiệm vụ duy nhất trong phạm vi, trưởng nhóm tạo, tiêu đề/mô tả phần việc, tệp dữ liệu đính kèm, `assignee_student_code`/user phụ trách, trọng số % (kiểm tra tổng = 100% phía máy chủ), hạn nộp do trưởng nhóm đặt, chính sách trễ, phần trăm đã đánh giá/chốt, người đánh giá, thời điểm chốt; `submissions` (task_assignment_id, user nộp, trạng thái, đúng hạn/trễ hạn + số phút trễ) và `submission_versions` (phiên bản, tệp, người nộp, thời gian nộp giờ máy chủ, mã băm); `evaluation_history` lưu mọi thay đổi phần trăm/trọng số/hạn (cũ → mới, lý do, người thực hiện). Điểm nhóm/cá nhân tính từ công thức mục 3.7.5, không lưu điểm rời rạc không truy được nguồn.

### 6.2. Phân quyền theo phạm vi

| Hành động | Admin | Giảng viên | Trưởng nhóm | Thành viên |
|---|---|---|---|---|
| Tạo khoa, khóa thuộc khoa, phân công giảng viên vào khóa, tạo tài khoản giảng viên/sinh viên (từng người/hàng loạt Excel) | ✔ | — | — | — |
| Tạo lớp học phần, thêm trưởng nhóm vào lớp | Tạo hộ kèm chỉ định giảng viên + ghi phân công | Trong khóa được phân công; lớp mình phụ trách | — | — |
| Tạo group của nhóm, thêm thành viên vào nhóm | — | — (chỉ xem) | Nhóm mình | — |
| Tạo dự án, giao việc, duyệt việc | ✔ | Chỉ xem | Nhóm mình | — |
| Cập nhật tiến độ, nộp tệp, bình luận | ✔ | Chỉ xem | Nhóm mình | Việc của mình/nhóm mình |
| Tải tài liệu, phiên bản mới | ✔ | Chỉ xem/tải về | Nhóm mình | Nhóm mình |
| Nhắn tin dự án | Cả nhóm | Cả nhóm (1–N) | Chỉ giảng viên (N–1) | Chỉ giảng viên (N–1) |
| Xem tiến độ % các nhóm | Toàn hệ thống | Lớp mình | Nhóm mình | Nhóm mình |
| Tạo group nhóm, chia nhiệm vụ, đặt hạn nộp, đánh giá/chốt phần trăm và điểm | ✔ | — (chỉ xem) | Nhóm mình | — |
| Xem tiến độ %, trạng thái nộp, lịch sử đánh giá | ✔ | Lớp mình (chỉ đọc) | Nhóm mình | Của mình/nhóm mình |
| Nộp phần việc, nộp lại phiên bản mới | ✔ | — | Nhóm mình | Phần việc của mình/nhóm mình |
| Xuất bảng điểm Excel / đồng bộ Google Sheets | Toàn hệ thống | Lớp mình | Nhóm mình | — |

Mọi kiểm tra thực hiện phía máy chủ theo chuỗi Khoa → Khóa → Lớp học phần → Nhóm → Dự án, quyền giảng viên theo phân công từng khóa/lớp; socket kiểm tra quyền dự án trước khi cho vào phòng và trước mỗi tin gửi.

### 6.3. API dự kiến bổ sung

- Tổng quan admin: `GET /api/admin/overview` (chỉ admin, máy chủ chặn vai trò khác) trả số khoa, số khóa, tài khoản giảng viên, tài khoản sinh viên, tài khoản chưa đổi mật khẩu lần đầu, phân công giảng viên, khóa chưa có giảng viên; không trả KPI dự án/nhiệm vụ/tài liệu cho admin.
- Khoa/Khóa (đã triển khai backend 18/12/2026): `GET/POST /api/faculties` (admin); `GET /api/courses` (admin thấy hết kèm khoa + giảng viên được phân công, giảng viên chỉ thấy khóa mình được phân công), `POST /api/courses`, `PATCH /api/courses/:id` (admin, gắn `facultyId`); `POST /api/courses/:id/lecturers` phân công giảng viên vào khóa (admin, theo `lecturerId` hoặc email).
- Tài khoản (admin): `POST /api/admin/accounts` (lecturer/leader/member, mật khẩu mặc định + `must_change_password`), `GET /api/admin/accounts?role=`; nhập Excel hai bước `POST /api/admin/accounts/import/preview` (multipart `file` + `role`, chỉ xem trước, báo cáo từng dòng ok/error/exists) → `POST /api/admin/accounts/import/confirm` (chỉ tạo dòng hợp lệ, dòng đã tồn tại bỏ qua tuyệt đối không ghi đè/đặt lại mật khẩu). Đặt lại mật khẩu và nhật ký cấp tài khoản riêng: giai đoạn sau.
- Đăng nhập: `POST /api/auth/login` nhận `identifier` (email hoặc mã sinh viên, chấp nhận `email` cũ) và `expectedRole` (`admin`/`lecturer`/`student`, sinh viên gồm leader/member) — vai trò không khớp chế độ trả 403 báo rõ; kiểm tra tương tự ở hai API đổi mật khẩu lần đầu; nếu `must_change_password` thì không cấp token, trả trạng thái chờ đổi + `emailOnFile`/`smtpConfigured`; `POST /api/auth/first-change/request-code` gửi mã 6 số qua Gmail (giới hạn gửi lại, hết hạn 10 phút, lưu băm); `POST /api/auth/first-change/confirm` nhận mã + mật khẩu mới rồi cấp phiên; `POST /api/auth/register` trả 403 (đăng ký công khai đã tắt). Gửi email qua SMTP cấu hình trong `.env`.
- Lớp học phần: `GET /api/classes` (admin hết, giảng viên lớp mình phụ trách, sinh viên lớp mình là thành viên), `POST /api/classes` (bắt buộc `courseId` thuộc khóa giảng viên được phân công; admin tạo hộ phải có `lecturerId` và hệ thống ghi phân công khóa kèm theo), `GET /api/classes/:id` kèm thành viên + nhóm + tiến độ %, `POST /api/classes/:id/leaders` (giảng viên phụ trách/admin thêm trưởng nhóm).
- Nhóm: `POST /api/classes/:id/groups` (trưởng nhóm của lớp/admin), `POST /api/groups` (có `classId` thì siết theo trưởng nhóm của lớp), `POST /api/groups/:id/members` (trưởng nhóm của nhóm/admin thêm thành viên sinh viên; đồng thời vào thành viên lớp, không hạ trưởng nhóm).
- Tin nhắn: `GET /api/projects/:id/messages`, Socket.IO sự kiện gửi/nhận/đã đọc theo phòng dự án, xác thực JWT khi bắt tay.
- Nhiệm vụ/nộp phần việc/đánh giá (mục 3.7; không có API giảng viên đăng bài tập): `GET/POST /api/groups/:id/task-assignments` (trưởng nhóm chia nhiệm vụ mã nhiệm vụ + mã sinh viên phụ trách + trọng số + hạn nộp, máy chủ kiểm tra tổng = 100%), `PATCH /api/task-assignments/:id` (trưởng nhóm sửa/gia hạn/đổi trọng số, ghi nhật ký), `POST /api/task-assignments/:id/submissions` (thành viên nộp/nộp lại tạo phiên bản, máy chủ đóng dấu thời gian nộp và trạng thái trễ), `POST /api/task-assignments/:id/evaluate-percent` (trưởng nhóm đánh giá/chốt phần trăm kèm minh chứng và lý do), `GET /api/groups/:id/scores` (điểm nhóm/cá nhân theo công thức mục 3.7.5 + lịch sử thay đổi phần trăm; giảng viên lớp mình gọi ở chế độ chỉ đọc). API can thiệp của giảng viên chỉ xây khi tùy chọn mục 3.7.1 được duyệt.
- Bảng điểm/xuất dữ liệu (mục 3.8): `GET /api/scores/export.xlsx?scope=class|group|task&id=...` (sinh `.xlsx` phía máy chủ, kiểm tra quyền theo phạm vi, ghi nhật ký xuất); Google Sheets: `GET /api/integrations/google/connect` (bắt đầu OAuth), `GET /api/integrations/google/callback`, `DELETE /api/integrations/google` (ngắt kết nối, thu hồi token), `POST /api/scores/sheets/sync` (một nút bấm: chưa có `spreadsheet_id` theo lớp/nhóm thì tạo bảng tính mới, có rồi thì đồng bộ một chiều hệ thống → Sheets vào đúng bảng đó), `GET /api/scores/sheets/status` (trạng thái lần đồng bộ cuối + nhật ký lỗi). Refresh token Google lưu mã hóa phía máy chủ, không trả về trình duyệt.
- Tải tệp trong ngữ cảnh: dùng lại API tải tệp hiện có với preset dự án/công việc/tài liệu bắt buộc từ ngữ cảnh, gỡ đường tải không ngữ cảnh ở giao diện.

---

## 7. Kế hoạch triển khai theo giai đoạn

Thứ tự nguyên tắc: nền giao diện và lỗi nặng trước, chức năng phân cấp làm trên nền đó để nhất quán ngay từ đầu; mỗi giai đoạn nghiệm thu trên máy thật rồi mới sang giai đoạn sau.

### Giai đoạn A — Vá lỗi nặng giao diện (P0 trong `DE-XUAT-GIAO-DIEN.md`)

- Tách lỗi/đang tải/trống + nút thử lại (Admin, Activities, Upload và mọi màn); hết "Đang tải" vô hạn.
- Pending + disable mọi submit/hành động; xác nhận hành động nhạy cảm; focus visible toàn hệ thống; modal/drawer hoàn chỉnh (focus trap, Escape, trả focus); sửa tràn điện thoại; Avatar reset lỗi ảnh.
- Kiểm chứng nút hiện/ẩn mật khẩu và lỗi đăng nhập theo trường trên giao diện thật.

**Nghiệm thu:** chụp màn hình từng màn ở 375/1366px không tràn; ngắt API giả lập thấy khối lỗi + thử lại; bấm đúp submit không gửi trùng; Tab/Escape đi hết modal; đổi vai trò/khóa tài khoản có hộp xác nhận.

### Giai đoạn B — Đợt giao diện (sau khi phân cấp xong): panel đóng/mở trước, rồi design token/component/khung phân cấp

Thứ tự đã chốt: **hoàn thiện phân cấp trước, xong mới qua giao diện**; đợt phân cấp chỉ kèm giao diện tối thiểu. Đợt giao diện này bắt đầu bằng panel đóng/mở, chưa làm việc khác trước nó.

- **Việc đầu tiên: panel đóng/mở được** — sidebar/panel thu gọn–mở rộng, trạng thái ổn định không nhảy layout, nhớ trạng thái người dùng chọn, dùng được trên mobile (overlay/drawer).
- Token trong `index.css`; component Button/Input/Select/Badge/EmptyState/Skeleton/Table/Modal/Toast; thay dần từng màn.
- Khung chung mới: sidebar theo vai trò, breadcrumb theo ngữ cảnh Khoa → Khóa → Lớp học phần → Nhóm → Dự án, thanh trên cùng có chỗ cho tìm kiếm và chuông tin nhắn.
- Dashboard rút KPI (theo quyết định của Thắng), KPI bấm được; Tasks hiện ưu tiên/tiến độ/quá hạn; format ngày tiếng Việt mọi nơi.

**Nghiệm thu panel (bắt buộc đạt trước các việc giao diện còn lại):** đóng/mở mượt; nội dung không nhảy layout khi đóng/mở; reload giữ đúng trạng thái đã chọn; mobile mở dạng overlay/drawer, đóng được, không che thao tác chính. **Nghiệm thu chung:** các màn dùng chung component, khoảng cách/nút nhất quán khi chụp đối chiếu; breadcrumb đúng ngữ cảnh Khoa → Khóa → Lớp học phần → Nhóm → Dự án → Công việc; không màn nào còn dòng mô tả dưới H1.

### Giai đoạn C — Khóa, tài khoản, đăng nhập Gmail/mã sinh viên

- API + màn hình tối thiểu Khoa/Khóa/phân công giảng viên (admin); tạo tài khoản giảng viên (từng người/hàng loạt Excel, đăng nhập bằng Gmail được cấp); tạo tài khoản sinh viên (từng người/hàng loạt Excel, đăng nhập bằng mã sinh viên); đặt lại mật khẩu.
- Nhập Excel theo mục 3.6.2: mẫu Excel chuẩn, xem trước, kiểm tra trùng mã/email, báo cáo lỗi từng dòng, xác nhận mới ghi, không ghi đè tài khoản đã tồn tại/đã đổi mật khẩu; nhật ký cấp tài khoản.
- Mật khẩu mặc định theo hướng đã chốt mục 3.6.3: sinh viên cấp hàng loạt mật khẩu mặc định bằng mã sinh viên, lần đầu bắt buộc đổi ngay với mã xác thực 6 số gửi qua Gmail (mục 3.6.2); cấu hình SMTP trong `.env`, bảng `password_change_codes` lưu mã dạng băm + hạn 10 phút + số lần thử; Gmail nhận mã lấy từ hồ sơ nếu Excel có (hiện che một phần), chưa có thì sinh viên tự nhập Gmail của mình và lưu vào hồ sơ sau khi xác thực; khóa tạm sau nhiều lần đăng nhập sai/nhập sai mã; gửi lại mã có giới hạn; bỏ đăng ký công khai (theo quyết định của Thắng). Áp dụng tương tự cho giảng viên nếu Thắng duyệt đề xuất.

**Nghiệm thu:** admin tạo khóa, tạo giảng viên, cấp 30 sinh viên từ file Excel mẫu (có dòng trùng/lỗi/Gmail sai định dạng để xem báo cáo từng dòng và xem trước; dòng thiếu Gmail vẫn tạo được); giảng viên đăng nhập bằng Gmail; sinh viên có Gmail trong hồ sơ đăng nhập lần đầu bằng mã sinh viên + mật khẩu mặc định thì bị chặn ở màn đổi mật khẩu, thấy Gmail che một phần và nhận mã 6 số trong Gmail đó; sinh viên chưa có Gmail trong hồ sơ thì tự nhập Gmail của mình, nhận mã, xác thực đúng thì Gmail được lưu vào hồ sơ, nhập đúng mã và đặt mật khẩu mới không trùng mã sinh viên thì vào được hệ thống, đăng nhập lại bằng mật khẩu mới thành công và mật khẩu mặc định không còn dùng được; nhập sai mã 5 lần bị khóa tạm, mã hết hạn sau 10 phút không dùng được, gửi lại mã bị giới hạn; nhập lại cùng file không đặt lại mật khẩu tài khoản đã đổi; mã sinh viên/email trùng bị chặn; đăng nhập sai nhiều lần bị khóa tạm; người ngoài không tự đăng ký được.

### Giai đoạn D — Lớp, nhóm theo lớp, tiến độ phần trăm

- API + màn hình tối thiểu Lớp học phần của tôi (trong khóa được phân công), Chi tiết lớp học phần (tab Nhóm/Sinh viên/Hoạt động), giảng viên phụ trách thêm trưởng nhóm, trưởng nhóm tạo group/thêm thành viên.
- Phân quyền theo phân công khóa/lớp ở API; nhóm cũ gán vào lớp học phần; màn chi tiết nhóm/dự án theo tab và breadcrumb đầy đủ Khoa → Khóa → Lớp học phần → Nhóm → Dự án (giao diện hoàn chỉnh ở giai đoạn B).

**Nghiệm thu:** giảng viên chưa được phân công khóa không tạo được lớp học phần trong khóa đó; giảng viên A không xem được lớp học phần của giảng viên B; sinh viên nhóm này không xem được tài liệu nhóm khác cùng lớp; bảng lớp hiện đúng tiến độ % khớp dữ liệu công việc; trưởng nhóm thêm được thành viên trong lớp, không thêm được người ngoài lớp.

### Giai đoạn E — Tải tệp trong ngữ cảnh

- Nộp tệp từ công việc, tải tài liệu từ dự án, phiên bản mới từ tài liệu; bỏ màn Upload độc lập và nút tải toàn cục; kho tài liệu lọc theo Lớp → Nhóm → Dự án.

**Nghiệm thu:** nộp tệp từ công việc xong trạng thái chuyển "đã nộp" và tệp đúng ngữ cảnh; không còn đường tải tệp không ngữ cảnh; giảng viên tải về được nhưng không tải lên thay sinh viên.

### Giai đoạn F — Nhắn tin dự án real-time

- Socket.IO xác thực JWT, phòng theo dự án, API lịch sử tin, đã đọc/huy hiệu chưa đọc, tab Tin nhắn trong dự án + hộp thư theo dự án, ghi rõ người nhận từng tin.

**Nghiệm thu:** giảng viên gửi tin, mọi thành viên nhóm đang mở trang nhận ngay; sinh viên trả lời, chỉ giảng viên nhận, sinh viên khác không thấy; mất mạng nối lại nhận đủ tin chưa đọc; người ngoài dự án không vào được phòng.

### Giai đoạn G — Bàn giao nhóm quản lý: chia nhiệm vụ, nộp phần việc, đánh giá phần trăm quy điểm 10

- Schema + API + giao diện mục 3.7: trưởng nhóm tạo group, tải dữ liệu/phần việc lên, chia nhiệm vụ mã nhiệm vụ + mã sinh viên phụ trách + trọng số (tổng 100%) + hạn nộp/giới hạn thời gian do trưởng nhóm đặt; thành viên nộp phần việc có phiên bản + thời gian nộp + trạng thái đúng/trễ hạn; trưởng nhóm đánh giá/chốt phần trăm kèm minh chứng và lý do, điểm nhóm/cá nhân quy thang 10 theo công thức mục 3.7.5; nhật ký minh bạch lịch sử thay đổi; giảng viên xem tiến độ/trạng thái chỉ đọc và nhắn tin. Không xây luồng giảng viên đăng bài tập/chốt điểm.

**Nghiệm thu:** trưởng nhóm chia 3 nhiệm vụ trọng số 50/30/20 gắn mã sinh viên từng người kèm hạn nộp, tổng khác 100% bị cảnh báo/chặn chốt đánh giá; thành viên nộp đúng hạn và một người nộp trễ bị đánh dấu trễ kèm số phút, nộp lại tạo phiên bản mới giữ bản cũ; trưởng nhóm đánh giá 100/80/50% thì điểm nhóm hiện 8,4 và điểm cá nhân từng người tính riêng đúng công thức; thành viên xem được phần trăm của mình và lịch sử cũ → mới, chỉnh phần trăm sau chốt phải ghi lý do; giảng viên xem được tiến độ/trạng thái/điểm của lớp mình nhưng gọi API đăng bài/đặt hạn/chốt điểm bị chặn; thành viên khiếu nại qua tin nhắn N–1 chỉ giảng viên nhận; sinh viên nhóm khác không xem/nộp thay được phần việc của nhóm này.

### Giai đoạn H — Bảng điểm: xuất Excel trước, đồng bộ Google Sheets sau

- **H1 Xuất Excel** (làm cùng/cuối giai đoạn G): sinh `.xlsx` phía máy chủ theo lớp/nhóm/bài tập, cột mã sinh viên, họ tên, nhiệm vụ, trọng số, phần trăm, điểm 10, trạng thái nộp (mục 3.8.1), kiểm tra quyền theo phạm vi, nhật ký xuất.
- **H2 Đồng bộ Google Sheets** (giai đoạn sau, vì cần OAuth và quyền truy cập): kết nối tài khoản Google một lần qua OAuth, nút đồng bộ một nút bấm không dán link, lưu `spreadsheet_id` theo lớp/nhóm, đồng bộ một chiều hệ thống → Sheets, trạng thái lần đồng bộ cuối + nhật ký lỗi + thử lại (mục 3.8.2).

**Nghiệm thu:** trưởng nhóm xuất Excel nhóm mình mở được, số liệu khớp bảng điểm trên web (phần trăm, điểm 8,4 của ví dụ giai đoạn G, trạng thái trễ hạn); giảng viên xuất được lớp mình, trưởng nhóm nhóm khác và thành viên gọi API xuất bị chặn; kết nối Google một lần, bấm đồng bộ lần đầu tự tạo bảng tính và hiện nút mở, sửa điểm trên web rồi bấm đồng bộ lại thì bảng tính cập nhật đúng mà không tạo bảng mới, sửa tay trên Sheets không ghi ngược vào hệ thống; ngắt quyền/xóa bảng tính thì hiện lỗi rõ ràng kèm thử lại/kết nối lại, không tạo trùng âm thầm.

### Giai đoạn I — Hoàn thiện và bàn giao

- Rà soát toàn bộ theo checklist mục 8; cập nhật README (phiên bản PostgreSQL chuẩn, sao lưu/khôi phục), dọn nợ kỹ thuật mục 2.4 (theo phép của Thắng với thao tác xóa); chốt tài liệu SDLC thành bản đã duyệt.

**Nghiệm thu:** checklist mục 8 đạt toàn bộ; Thắng dùng thử trọn luồng admin → giảng viên → trưởng nhóm → thành viên trên dữ liệu thật của một lớp.

---

## 8. Kiểm thử

### 8.1. Kiểm thử chức năng theo vai trò

- Bốn tài khoản mẫu admin/giảng viên/trưởng nhóm/thành viên đi trọn luồng mục 7; mỗi vai trò thử cả hành động được phép và bị cấm (truy cập dữ liệu ngoài phạm vi phải bị chặn ở API, không chỉ ẩn nút).
- Đăng nhập: sai mật khẩu, mã sinh viên không tồn tại, tài khoản bị khóa, mật khẩu mặc định ép đổi kèm mã xác thực Gmail (đúng mã, sai mã, mã hết hạn, gửi lại quá giới hạn, mật khẩu mới trùng mã sinh viên bị chặn, chưa đổi xong không vào được hệ thống), refresh giữ phiên, đăng xuất thu hồi phiên.
- Cấp hàng loạt: danh sách có dòng trùng, thiếu mã, sai định dạng — báo cáo đúng từng dòng, không tạo nửa chừng mất kiểm soát.
- Tải tệp: sai định dạng, quá dung lượng, phiên bản mới, bản chính thức, khôi phục, so sánh; nộp tệp gắn đúng công việc.
- Tin nhắn: 1–N, N–1, chưa đọc, nối lại sau mất mạng, người ngoài dự án bị chặn.
- Bảng điểm/xuất dữ liệu: xuất Excel đúng phạm vi lớp/nhóm/bài tập và khớp số liệu web, xuất vượt phạm vi bị chặn; Google Sheets kết nối OAuth, bấm một nút tạo bảng tính, đồng bộ lại không tạo trùng, sửa tay trên Sheets không ghi ngược, mất quyền/bảng bị xóa hiện lỗi và thử lại được (mục 3.8).

### 8.2. Kiểm thử giao diện

- Chụp màn hình trước/sau mỗi giai đoạn ở 375/768/1366px; kiểm tra tràn ngang, vùng bấm, tương phản, focus bàn phím, modal Escape/trả focus.
- Ba trạng thái mỗi màn: đang tải (skeleton), trống (hai loại), lỗi (có thử lại) — kiểm bằng dữ liệu thật, dữ liệu rỗng và ngắt API giả lập.
- Không kết luận đạt chỉ từ đọc code; phải nhìn giao diện thật.

### 8.3. Kiểm thử kỹ thuật

- `npm run lint` (TypeScript) và test hiện có (`server/validation.test.ts`, `src/utils/hubLogic.test.ts`) chạy trên máy thật mỗi giai đoạn; bổ sung test cho phân quyền theo lớp và quy tắc tin nhắn khi làm giai đoạn D/F.
- Khởi động lại máy chủ: schema chạy lại không lỗi, phiên đăng nhập còn hiệu lực nhờ refresh token.
- Sao lưu database rồi khôi phục thử vào database trống, kiểm tra đăng nhập và dữ liệu.

---

## 9. Rủi ro và phương án

| Rủi ro | Ảnh hưởng | Phương án |
|---|---|---|
| Đổi điều hướng sang phân cấp làm người dùng quen màn cũ bị lạc | Thao tác chậm, phản hồi xấu | Giữ tên màn quen thuộc, breadcrumb rõ, triển khai theo giai đoạn B→D, không đổi tất cả một lúc |
| Phân quyền theo lớp sót một route | Lộ dữ liệu nhóm/lớp khác | Kiểm tra quyền tập trung theo chuỗi phân cấp, test bị cấm theo vai trò ở mục 8.1, rà soát route khi nghiệm thu |
| Cấp hàng loạt sinh viên sai dữ liệu nguồn | Tài khoản trùng/sai mã, sinh viên không đăng nhập được | Báo cáo từng dòng, không ghi đè tài khoản cũ, admin xem trước danh sách trước khi tạo |
| Mật khẩu mặc định bằng Gmail/mã sinh viên bị đoán | Người khác đăng nhập thay trước lần đăng nhập đầu, đổi mật khẩu khóa chủ thật | Hướng đã chốt mục 3.6.3: đổi lần đầu bắt buộc xác thực mã 6 số qua Gmail của sinh viên (kẻ biết mã sinh viên mà không cầm Gmail không hoàn tất được), mã hết hạn 10 phút lưu dạng băm, khóa tạm khi sai nhiều lần, nhật ký cấp tài khoản; rủi ro còn lại: Gmail trong hồ sơ sai hoặc SMTP không gửi được thì sinh viên kẹt ở màn đổi — cần kiểm tra định dạng cột Gmail khi nhập, đường tự nhập Gmail khi hồ sơ trống, và quy trình admin hỗ trợ đặt lại |
| Socket.IO thêm bề mặt tấn công/lỗi kết nối | Lộ tin nhắn, tin không tới | Xác thực JWT khi bắt tay, kiểm tra quyền dự án phía máy chủ, lịch sử tin qua API để đồng bộ lại |
| Tệp tải lên lớn/độc hại | Đầy đĩa, rủi ro bảo mật | Chính sách định dạng/dung lượng, tên lưu ngẫu nhiên, SHA-256, thư mục uploads tách khỏi code |
| PostgreSQL trên máy cá nhân tắt/mất dữ liệu | Hệ thống không chạy, mất dữ liệu | Hướng dẫn bật dịch vụ, sao lưu định kỳ + thử khôi phục, ghi rõ trong README |
| Phạm vi phình (thêm điểm danh, sổ điểm chính thức, giảng viên đăng bài...) | Chậm tiến độ, giao diện rối | Giữ ngoài phạm vi mục 1.4; đánh giá phần trăm quy điểm 10 chỉ trong nhiệm vụ nhóm do trưởng nhóm quản lý (mục 3.7), đề xuất mới ghi vào mục 10 để Thắng duyệt riêng |
| Trưởng nhóm tự chấm thiên vị / chia trọng số không công bằng | Tranh cãi trong nhóm, điểm không tin được | Nhật ký minh bạch mọi thay đổi phần trăm/trọng số/hạn kèm lý do và minh chứng; tổng trọng số ép = 100%; thành viên xem được phần trăm của mình và lịch sử; khiếu nại qua tin nhắn N–1 cho giảng viên, giảng viên xem nhật ký và trao đổi với nhóm qua tin 1–N (mục 3.7.5); can thiệp trực tiếp của giảng viên chỉ khi tùy chọn mục 3.7.1 được duyệt |
| Tranh cãi đúng hạn/trễ hạn, sửa hạn nộp âm thầm | Sinh viên khiếu nại điểm | Thời gian nộp đóng dấu giờ máy chủ, phiên bản bài nộp giữ đủ, trưởng nhóm sửa/gia hạn ghi nhật ký (mục 3.7.2, 3.7.3) |
| Sinh viên tự nhập Gmail người khác ở lần đầu (khi hồ sơ chưa có Gmail) | Mã xác thực về tay người khác, chiếm tài khoản | Ưu tiên Gmail trong hồ sơ nếu Excel đã có (hiện che, không sửa tại chỗ); chỉ tự nhập khi hồ sơ trống và lưu sau xác thực; admin đặt lại được khi có tranh chấp (mục 3.6.2) |
| Đồng bộ Google Sheets lệch dữ liệu / mất quyền OAuth | Bảng tính cũ, điểm trên Sheets khác hệ thống, tạo trùng nhiều bảng | Đồng bộ một chiều hệ thống → Sheets, DATAHUB là nguồn đúng; lưu `spreadsheet_id` theo lớp/nhóm; trạng thái lần đồng bộ cuối + nhật ký lỗi + thử lại; mất quyền/bảng bị xóa phải hỏi xác nhận trước khi tạo bảng mới; refresh token mã hóa, ngắt kết nối thu hồi được (mục 3.8.2). Làm Excel trước để có đường xuất ổn định không phụ thuộc Google |
| Xuất bảng điểm vượt phạm vi | Lộ điểm lớp/nhóm khác | Kiểm tra quyền phía máy chủ theo lớp/nhóm/bài tập, thành viên không xuất toàn nhóm, nhật ký xuất (mục 3.8.1) |

---

## 10. Đề xuất nâng cấp tiếp theo và quyết định cần Thắng chốt

### 10.1. Đề xuất sau giai đoạn này (chưa làm, chờ duyệt)

1. Tìm kiếm toàn cục trong phạm vi được phép (lớp, nhóm, dự án, tài liệu) từ thanh trên cùng.
2. Thông báo trong hệ thống (công việc sắp hạn, được giao việc, tin nhắn) ngoài huy hiệu tin nhắn.
3. Biểu đồ tiến độ theo tuần cho lớp/nhóm (cần bảng snapshot tiến độ).
4. Xuất báo cáo tiến độ lớp ra PDF cho giảng viên (xuất Excel bảng điểm đã thuộc phạm vi mục 3.8).
5. Dark mode (chỉ sau khi design token xong).
6. Nhật ký quản trị riêng và trang thống kê toàn hệ thống cho admin.

### 10.2. Quyết định cần Thắng chốt trước khi triển khai

1. **Đăng ký công khai ở màn đăng nhập**: bỏ hẳn (đúng mô hình admin cấp tài khoản) hay giữ? Đề xuất: bỏ.
2. **Dashboard**: rút còn 4 KPI + cảnh báo quá hạn, hay giữ 8 KPI? Đề xuất: rút còn 4.
3. **Màu nhận diện**: giữ blue-600 hiện tại hay đổi màu riêng cho DATAHUB?
4. **Thứ tự làm**: giai đoạn A (vá lỗi giao diện) ngay, hay gộp thẳng vào giai đoạn C/D (khóa/lớp)? Đề xuất: A → B trước, ngắn và làm nền cho mọi màn mới.
5. **Sinh viên vào lớp**: theo chuỗi đã chốt giảng viên thêm trưởng nhóm rồi trưởng nhóm thêm thành viên; có thêm đường sinh viên tự vào lớp bằng mã mời rồi giảng viên duyệt không? Đề xuất: chưa thêm, giữ chuỗi đơn giản.
6. **Tạo group/nhóm**: đã chốt trưởng nhóm tự tạo group của nhóm mình; giảng viên có cần duyệt group mới không? Đề xuất: không duyệt, giảng viên xem tiến độ là đủ.
7. **Phiên bản PostgreSQL chuẩn** cho tài liệu/hướng dẫn: máy đang chạy 18, tài liệu cũ ghi 14 — chốt 18 để khớp thực tế?
8. **Dọn nợ kỹ thuật**: cho phép xóa file SQLite cũ, script migration một lần và `reset_pg.ps1` sau khi hệ thống ổn định không?
9. **Áp dụng xác thực Gmail cho giảng viên lần đầu** (mục 3.6.2): sinh viên đã chốt bắt buộc đổi mật khẩu lần đầu kèm mã 6 số gửi qua Gmail; giảng viên có áp dụng tương tự không? Đề xuất: có.
10. **Phân quyền theo chuỗi** (mục 3.6.4) đã chốt: admin tạo khoa/khóa + tài khoản, giảng viên tạo lớp + thêm trưởng nhóm, trưởng nhóm tạo group + giao việc + chấm điểm. Còn điểm nào muốn đổi không?
11. **Nộp trễ** (mục 3.7.4): quá hạn vẫn nộp được nhưng đánh dấu trễ (đề xuất mặc định), khóa cứng sau hạn, hay ân hạn rồi khóa? Chính sách do trưởng nhóm chọn theo từng nhiệm vụ hay cố định toàn hệ thống?
12. **Điểm cá nhân và điểm nhóm** (mục 3.7.5): hiện cả hai như đề xuất, hay chỉ điểm nhóm / chỉ điểm cá nhân? Làm tròn 1 chữ số thập phân chốt không?
13. **Can thiệp của giảng viên** (mục 3.7.1): giữ tùy chọn giảng viên gia hạn/chỉnh phần trăm khi có khiếu nại (mặc định tắt) hay bỏ hẳn, chỉ xử lý qua tin nhắn và trưởng nhóm tự điều chỉnh? Đề xuất: giữ tùy chọn, mặc định tắt.
14. **Bảng điểm xuất ngoài** (mục 3.8): chốt làm Excel trước, Google Sheets giai đoạn sau không? Tài khoản Google dùng để đồng bộ là của giảng viên, của trưởng nhóm, hay một tài khoản chung của hệ thống? Đề xuất: tài khoản của người bấm đồng bộ, đồng bộ một chiều hệ thống → Sheets.

---

*Hết tài liệu. Sau khi Thắng duyệt và chốt mục 10.2, triển khai bắt đầu từ giai đoạn A mục 7, nghiệm thu từng giai đoạn trên máy thật.*

### Cập nhật 18/12/2026 — Xuất Excel bàn giao tài khoản và gọn màn phân cấp (đã triển khai code)

- Admin xuất Excel bàn giao tài khoản giảng viên/sinh viên theo vai trò và khóa (nút **Xuất Excel bàn giao** ở mục Tài khoản, chọn khóa hoặc tất cả): file `.xlsx` gồm họ tên, vai trò, Gmail, mã sinh viên, khoa, khóa, trạng thái mật khẩu và cột **Mật khẩu mặc định ban đầu (chỉ dùng đăng nhập lần đầu, bắt buộc đổi ngay)** — chỉ ghi cho tài khoản chưa đổi mật khẩu lần đầu (giảng viên = Gmail, sinh viên = mã sinh viên), tài khoản đã đổi để trống; kèm trang hướng dẫn bàn giao. API `GET /api/admin/accounts/export.xlsx?role=&courseId=` chỉ admin, mỗi lần xuất ghi nhật ký `export_accounts`.
- Màn phân cấp gọn lại: form tạo tài khoản và form nhập Excel mặc định thu gọn sau nút **Tạo tài khoản** / **Nhập từ Excel**, bấm mới mở, không hiện ngay chiếm màn hình.
- Màn admin tối ưu theo popup xem chi tiết: màn chính chỉ hiện gọn số lượng và nút **Xem danh sách khoa / Xem danh sách khóa / Xem giảng viên phụ trách / Xem danh sách tài khoản**; bấm mở popup trên màn hình chứa bảng danh sách, trong popup có **Xuất Excel**, **Xuất PDF** (in/lưu PDF), riêng popup tài khoản có thêm lọc giảng viên/sinh viên, chọn khóa và **Xuất Excel bàn giao**; popup khóa/phân công có form phân công giảng viên theo từng khóa. Không hiện danh sách dài ngay dưới form nữa.

### Cập nhật 18/12/2026 — hệ màu nút và bỏ mã khóa khỏi giao diện

- Hệ màu nút nhất quán trong `src/index.css`: hành động tạo/nhập chính như Tạo khóa, Tạo tài khoản, Nhập từ Excel `btn-primary` (đỏ); còn lại xanh vừa phải — xem danh sách/chi tiết `btn-secondary` (viền xanh nhạt), xuất Excel `btn-excel` (xanh), xuất PDF `btn-pdf` (viền xanh nhạt), đóng/hủy `btn-neutral` (xanh nhạt), nguy hiểm `btn-danger`. Đã áp dụng màn phân cấp/admin: nút Tạo khóa khác hẳn nút Xem danh sách khoa/khóa.
- Bỏ ô mã khóa khỏi form tạo khóa và cột mã khóa khỏi danh sách/xuất; giao diện chỉ dùng tên khóa (ví dụ K11). Máy chủ tự sinh mã nội bộ từ tên khóa khi tạo/sửa để giữ ràng buộc duy nhất trong cơ sở dữ liệu, admin không phải nhập.

### Cập nhật 18/12/2026 — popup gần full màn hình và rút gọn nhãn

- Popup xem danh sách khoa/khóa/tài khoản/giảng viên phụ trách gần full màn hình: chừa khoảng 50px ở top/left/bottom/right trên desktop, co lại 24px/12px trên màn nhỏ; heading, bộ lọc, bảng và ngăn phân công có khoảng trống rộng rõ ràng.
- Rút gọn nhãn thừa trong màn phân cấp/popup: "Xuất Excel bàn giao" thành "Xuất Excel" (kể cả thông báo và tên file), "Khóa xuất Excel bàn giao" thành "Khóa", "Danh sách tài khoản" (bộ lọc) thành "Tài khoản", "Phân công giảng viên" thành "Phân công", "Nhập tài khoản từ Excel" thành "Nhập từ Excel", nút đóng form thành "Đóng"; trường không bắt buộc ghi ở placeholder. Giữ hệ màu tạo/nhập đỏ, còn lại xanh vừa.

### Cập nhật 18/12/2026 — tối ưu panel giảng viên và sinh viên theo chuẩn admin

- Panel giảng viên: **Lớp học phần · Tiến độ · Giao bài tập · Tin nhắn**. Panel sinh viên (trưởng nhóm/thành viên): **Tổng quan · Lớp & nhóm · Dự án nhóm · Nhiệm vụ · Tài liệu · Điểm của mình · Tin nhắn**. Sidebar thu gọn/mở ổn định như cũ; bỏ nút tải tệp đứng rời trên thanh trên, nộp tệp trong ngữ cảnh nhiệm vụ/tài liệu.
- Màn Lớp học phần/Lớp & nhóm gọn như admin: màn chính chỉ số lượng lớp/nhóm/sinh viên và hàng lớp gọn; form tạo lớp thu sau nút đỏ **Tạo lớp học phần**; danh sách lớp, sinh viên, nhóm mở popup gần full màn hình chừa khoảng 50px desktop, heading cố định, nội dung cuộn riêng, có Xuất Excel và Đóng. Trong popup: giảng viên thêm trưởng nhóm, trưởng nhóm tạo nhóm và thêm thành viên bằng mã sinh viên; nhóm hiện tiến độ %, đã duyệt %, quá hạn và thành viên.
- Tiến độ giảng viên dùng API mới `GET /api/lecturer/progress` (chỉ giảng viên, chỉ lớp mình phụ trách): 4 KPI lớp/nhóm/sinh viên/quá hạn, danh sách nhóm rút gọn kèm thanh tiến độ, popup Xem sinh viên/Xem nhóm có Xuất Excel. Phần trăm lấy từ dữ liệu nhiệm vụ thật, không bịa số.
- Giao bài tập: giảng viên tạo được bài trong dự án thuộc lớp mình phụ trách (máy chủ kiểm tra), người nhận chỉ chọn trong thành viên dự án; duyệt đạt/yêu cầu sửa chỉ trưởng nhóm và chỉ khi đã nộp. Sinh viên nộp tệp/nộp bài ngay trong nhiệm vụ; bình luận mở popup gần full màn hình.
- Dự án nhóm: bỏ tạo nhóm rời khỏi lớp (tạo nhóm ở Lớp & nhóm), form tạo dự án thu sau nút đỏ, thành viên nhóm xem trong popup. Tài liệu: nhãn gọn, nút Bản mới đỏ, còn lại xanh vừa; màn phiên bản nối đúng VersionHistoryView thay vì hiện lại kho tài liệu.
- Điểm của mình: hiện tiến độ % thật, việc đã duyệt, quá hạn và popup đóng góp nhóm; điểm thang 10 ghi **Chưa có** vì backend chấm điểm chưa làm, không suy diễn điểm từ phần trăm.
- Tin nhắn: giữ mục trong panel cả giảng viên và sinh viên, màn ghi rõ **Tin nhắn theo nhóm chưa mở** vì API/Socket.IO 1–N/N–1 chưa triển khai, không giả lập dữ liệu.
- Hệ màu toàn các màn trên: tạo/nhập/nộp chính đỏ (`btn-primary`), xem/xuất/đóng xanh vừa hoặc viền xanh nhạt; nhãn ngắn gọn, không dòng mô tả dưới H1.

### Cập nhật 18/12/2026 — mật khẩu mặc định NAU@123 và cột mật khẩu trong Excel

- Mật khẩu mặc định: giảng viên **NAU@123** (N A U viết hoa, dấu @, 123), sinh viên là **mã sinh viên**; admin đặt mật khẩu riêng thì dùng mật khẩu riêng. Áp dụng cả tạo từng người và nhập Excel hàng loạt khi cột/ô mật khẩu để trống; placeholder form hiện rõ mặc định theo vai trò.
- Cột `users.password_is_default` phân biệt mặc định hệ thống với mật khẩu đặt riêng. Xuất Excel tài khoản luôn có cột **Mật khẩu mặc định ban đầu**: giảng viên chưa đổi lần đầu và đang dùng mặc định ghi NAU@123, sinh viên tương tự ghi mã sinh viên; đã đổi hoặc đặt riêng để trống, trạng thái ghi rõ đặt riêng chưa đổi lần đầu. Trang hướng dẫn trong file ghi quy tắc này.
- Khi máy chủ khởi động, tài khoản giảng viên cũ chưa đổi lần đầu chỉ được chuyển từ mặc định Gmail cũ sang NAU@123 khi kiểm tra hash xác minh đúng mật khẩu hiện tại là Gmail; tài khoản đặt riêng, đã đổi và admin không bị đụng. Sinh viên cũ chưa đổi được gắn cờ mặc định chỉ khi hash khớp mã sinh viên.
- Giữ nguyên bắt buộc đổi mật khẩu lần đầu kèm mã 6 số qua Gmail; mật khẩu mới không được trùng NAU@123, tên đăng nhập, mã sinh viên hoặc email; đổi xong tắt cờ mặc định.

### Cập nhật 18/12/2026 — Tin nhắn thật 1-N / N-1 realtime

- Hội thoại theo **nhóm** (`messages.group_id`, không bắt buộc có dự án): giảng viên phụ trách lớp của nhóm gửi **cả nhóm** (mọi thành viên thấy); sinh viên trả lời **chỉ giảng viên** thấy, thành viên khác không thấy trả lời của nhau — ép ở truy vấn lịch sử, danh sách hội thoại, đếm chưa đọc và người nhận Socket.IO.
- API: `GET /api/messages/conversations`, `GET /api/messages/groups/:groupId` (lịch sử + đánh dấu đã đọc), `POST /api/messages/groups/:groupId` (gửi, audience suy từ vai trò phía máy chủ). Chỉ giảng viên/trưởng nhóm/thành viên thuộc nhóm hoặc phụ trách lớp của nhóm; admin không dùng màn này.
- Realtime Socket.IO (`socket.io` + `socket.io-client`): xác thực JWT khi bắt tay, chặn tài khoản chưa đổi mật khẩu lần đầu, phòng theo từng người dùng, máy chủ gửi đích danh người nhận hợp lệ; mất kết nối tự nối lại, token hết hạn thì refresh rồi nối lại; lịch sử luôn lấy qua REST.
- Giao diện: danh sách nhóm gọn kèm huy hiệu chưa đọc, bấm mở popup hội thoại gần full màn hình chừa khoảng 50px desktop, nhãn rõ **Cả nhóm** / **Chỉ giảng viên**, nút **Gửi** đỏ, **Đóng** xanh nhạt, Enter gửi, Shift+Enter xuống dòng.
- Cần chạy `npm install` một lần để cài `socket.io` và `socket.io-client`, rồi khởi động lại server.

### Cập nhật 18/12/2026 — làm nốt các phần còn lại (Thắng ra lệnh, kèm test)

- **Điểm thang 10:** nhiệm vụ có mã nhiệm vụ (tự sinh NV01... hoặc trưởng nhóm đặt, duy nhất trong dự án), mã sinh viên phụ trách, trọng số %; tổng trọng số dự án phải bằng 100% mới chốt đánh giá. Trưởng nhóm đánh giá phần trăm kèm lý do (`POST /api/tasks/:id/evaluate`), lịch sử ở `task_evaluations`; điểm cá nhân = phần trăm cá nhân/10, điểm nhóm = Σ(trọng số × phần trăm)/1000, làm tròn 1 chữ số. Sinh viên xem điểm/lịch sử ở Điểm của mình (`GET /api/scores/mine`); giảng viên xem bảng điểm lớp/nhóm chỉ đọc, khiếu nại qua tin nhắn.
- **Nộp trễ (mặc định):** quá hạn vẫn nộp được, hệ thống đóng dấu `submitted_at` + `late_minutes`, hiện nhãn trễ rõ ràng; không tự trừ điểm. Cài đặt `late_submission_policy=allow_mark_late`. **Can thiệp giảng viên mặc định tắt** (`lecturer_intervention=off`): giảng viên không chốt/chỉnh điểm trong luồng chính.
- **Xuất bảng điểm Excel:** `GET /api/scores/export.xlsx?scope=group|class&id=` phía máy chủ, kiểm tra quyền (trưởng nhóm nhóm mình, giảng viên lớp mình, admin), cột mã sinh viên/họ tên/lớp/nhóm/mã nhiệm vụ/trọng số/phần trăm/điểm 10/nộp/trễ/người đánh giá + tổng hợp điểm nhóm/cá nhân, ghi nhật ký xuất.
- **Google Sheets một nút bấm:** OAuth một lần (`/api/integrations/google/connect|callback`, DELETE ngắt + thu hồi), refresh token mã hóa AES-256-GCM phía máy chủ; `POST /api/scores/sheets/sync` tự tạo bảng tính lần đầu, lưu `spreadsheet_id` theo người dùng + phạm vi, đồng bộ một chiều hệ thống → Sheets, trạng thái/lỗi ở `sheets_syncs`. Cần Thắng cấu hình `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` trong `.env` và bấm Kết nối Google đồng ý cấp quyền một lần; chưa cấu hình thì nút báo rõ, không giả lập đã đồng bộ.
- **SMTP mã Gmail:** code gửi mã hoàn chỉnh; `GET /api/admin/smtp-status` chỉ báo khóa có/thiếu (không trả giá trị), `POST /api/admin/smtp-test` kiểm tra kết nối; `SMTP_MOCK=true` dùng transport giả lập để test không gửi thư thật. Thiếu `SMTP_PASS` (Gmail App Password) thì Thắng cần điền vào `.env`.
- **Tìm kiếm toàn cục:** `GET /api/search?q=` trong phạm vi được phép (nhóm/dự án/nhiệm vụ/tài liệu; giảng viên thêm lớp; admin thêm tài khoản/khóa), ô tìm trên thanh trên.
- **Thông báo trong hệ thống:** bảng `notifications`, chuông + huy hiệu chưa đọc; sự kiện giao việc, nộp bài, đánh giá, tin nhắn, nhắc sắp hạn 2 ngày.
- **Biểu đồ tiến độ:** snapshot theo ngày `group_progress_snapshots`, `GET /api/progress/chart` theo nhóm/lớp/phạm vi của mình, biểu đồ cột ở Tiến độ giảng viên và Bảng điểm.
- **Xuất PDF tiến độ:** `GET /api/progress/export.pdf?groupId=|classId=` sinh PDF phía máy chủ (nội dung bỏ dấu để tương thích font PDF chuẩn).
- **Dark mode:** nút mặt trăng/mặt trời trên thanh trên, nhớ lựa chọn `datahub-dark`.
- **Nhật ký quản trị riêng:** bảng `admin_audit_logs` + `GET /api/admin/audit`, thống kê `GET /api/admin/stats`, màn Nhật ký quản trị cho admin (thống kê, SMTP, nhật ký, cấu hình tải tệp).
- **Dọn nợ kỹ thuật:** Thắng đã duyệt "xoá luôn file không cần thiết" — xóa SQLite cũ, `reset_pg.ps1`, `pg_hba.conf.bak` sau khi xác minh `pg_hba.conf` dùng xác thực mật khẩu (không còn trust); chi tiết file đã xóa ghi trong báo cáo nghiệm thu.
- **Kết quả test 18/12/2026:** `npm run build` pass; `npm run lint` (tsc --noEmit) pass sau khi sửa 2 lỗi type; script `scripts/test-datahub.mjs` chạy thật trên server localhost:3000 **28/28 pass** (đăng nhập 3 vai trò, mã nhiệm vụ/trọng số, nộp trễ 726 phút, chặn thành viên/giảng viên chốt điểm 403, điểm nhóm 8.4, điểm cá nhân 8.6, lịch sử, xuất XLSX/PDF, tìm kiếm, thông báo, biểu đồ snapshot, Google status báo chưa cấu hình trung thực 400, Socket.IO JWT); dữ liệu test đã dọn sạch (0 user test còn lại). SMTP mock (`SMTP_MOCK=true`) gửi mã giả lập OK. Chưa test thật: đồng bộ Google Sheets (chưa có OAuth trong .env + chưa đồng ý), gửi Gmail thật (chưa có SMTP trong .env), giao diện đăng nhập từng vai trò trên Chrome (chờ Thắng Ctrl+F5 kiểm tra).
- **File đã xóa 18/12/2026 theo duyệt của Thắng:** `data/teamwork_hub.db`, `reset_pg.ps1`, `C:\Program Files\PostgreSQL\18\data\pg_hba.conf.bak` (đã xác minh pg_hba.conf chỉ dùng scram-sha-256, không trust), và log/script test tạm.
