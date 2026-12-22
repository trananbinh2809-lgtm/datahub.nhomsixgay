# Đề xuất cải thiện giao diện DATAHUB

Ngày lập: 18/12/2026. Phạm vi: đọc tĩnh toàn bộ `src/App.tsx`, `src/index.css`, `src/components/*.tsx` theo 3 skill `ui-ux-designer`, `ui-visual-validator`, `tailwind-design-system` và quy tắc trong `AGENTS.md` (UI first, không dòng mô tả nhỏ dưới H1). Chưa render kiểm chứng trực quan; các kết luận responsive/tương phản suy từ class Tailwind, cần chụp màn hình kiểm tra lại sau khi sửa.

## 1. Nhận xét tổng thể

### Đang ổn

- Ngôn ngữ thị giác nhất quán: nền slate-50, card trắng `border-slate-200 rounded-xl`, control `rounded-lg`, màu chính blue-600, thành công emerald, cảnh báo amber, lỗi red.
- H1 thống nhất `font-display text-xl font-bold`, không còn dòng mô tả nhỏ dưới tiêu đề theo đúng quy tắc của Thắng.
- Số liệu dùng `tabular-nums`, mã/dung lượng dùng `font-mono`; phần lớn form có label thật, filter có `aria-label`, nút icon quan trọng có `aria-label`.
- Trạng thái thường có chữ đi kèm màu (không chỉ dựa vào màu).
- Sidebar desktop + drawer mobile, breadcrumb, nút tải tệp nhanh trên top bar.

### Chưa ổn xuyên suốt

1. **Chưa có design token thật.** `index.css` mới khai báo 3 font; màu, spacing, chiều cao nút, padding card, cỡ chữ meta đều viết tay từng màn nên lệch nhau: `space-y-6` vs `space-y-8`, card `p-4/p-5/p-6`, nút primary `py-2` vs `py-2.5`, search `w-56` vs `w-64`, label `mb-1` vs `mb-1.5`.
2. **Focus bàn phím yếu.** Input/select `focus:border-blue-600 focus:outline-none` không ring; button hầu như không `focus-visible`. Viền `border-slate-300` trên trắng tương phản thấp, khó nhận diện ô nhập.
3. **Vùng bấm nhỏ.** Nút hành động `px-3 py-1.5 text-xs` cao ~28–30px, nút icon `p-1.5` ~28px; dưới mức thoải mái 40–44px trên cảm ứng.
4. **Trạng thái loading/trống/lỗi chưa thống nhất.** Dashboard có skeleton, Projects skeleton một phần, các màn còn lại chỉ chữ “Đang tải...”; nhiều màn lỗi API vẫn hiện đồng thời trạng thái trống, không nút thử lại; Activities và Upload thiếu xử lý lỗi tải đầu; Admin lỗi tải hiện “Đang tải” vô hạn.
5. **Feedback xa nơi thao tác.** Thông báo lỗi/thành công nằm đầu trang; thao tác ở cuối danh sách dài gần như không thấy. Lỗi nhiều nơi dùng `role="status"` thay vì `role="alert"`; không nút đóng, không đưa focus tới thông báo.
6. **Thiếu trạng thái pending.** Hầu hết submit/hành động (tạo, mời, duyệt, tải xuống, đổi vai trò, khóa tài khoản, restore...) không disable khi đang xử lý, dễ bấm đúp gửi trùng.
7. **Bảng chưa chuẩn.** Thiếu `scope="col"`, caption/aria-label, `min-w` cho bảng; cuộn ngang trên mobile không cột cố định, không dấu hiệu còn nội dung; ô truncate không `title` nên mất thông tin.
8. **Typography meta quá nhỏ.** `text-xs text-slate-500` dùng dày đặc; `text-slate-400` cho số dòng diff/icon quá mờ; nút emerald-600 chữ trắng cỡ nhỏ không đạt tương phản AA (cần emerald-700).
9. **Ngày tháng không nhất quán.** Projects/Tasks hiện `due_date` thô dạng ISO, nơi khác đã format tiếng Việt; form còn hard-code ngày mặc định sẽ cũ dần.
10. **Modal chưa hoàn chỉnh.** Modal bình luận và modal diff thiếu focus trap, Escape, bấm backdrop, khóa cuộn nền, trả focus về nút mở.

## 2. Đánh giá từng màn hình

### 2.1 Đăng nhập (AuthScreen)

- Bố cục hai cột lg, card đăng nhập/đăng ký, chuyển mode bằng segmented control: rõ ràng.
- **Xem mật khẩu:** đã có nút Eye/EyeOff kèm aria-label (bổ sung 18/12/2026). Cần kiểm chứng trực quan: nút cao 44px (`w-11`), focus ring, không che chữ khi mật khẩu dài.
- Chưa ổn: cột trái còn 3 dòng tính năng dạng tiêu đề phụ — cân nhắc rút gọn theo tinh thần UI gọn; lỗi đăng nhập chỉ một khối chung, không gắn theo trường, không chuyển focus; chưa có `autocomplete` (`email`, `current-password`, `new-password`) cho trình quản lý mật khẩu; đăng ký vẫn hiện dù định hướng hệ thống là admin cấp tài khoản — cần Thắng quyết định bỏ đăng ký công khai hay giữ; mobile cột trái chiếm nhiều chiều cao trước khi tới form, nên thu gọn thành logo + tiêu đề ngắn trên màn nhỏ.
- Đề xuất: thêm autocomplete, lỗi theo trường + `aria-invalid`, thu gọn cột trái trên mobile, quyết định bỏ/giữ đăng ký theo mô hình phân quyền mới.

### 2.2 Dashboard

- Skeleton loading tốt nhất hệ thống; 8 KPI, nhiệm vụ cần theo dõi, hoạt động gần đây; empty state có hướng dẫn.
- Chưa ổn: 8 KPI nhiều, trùng lặp (tổng nhiệm vụ / đang làm / đã hoàn thành / quá hạn) làm loãng điểm nhấn; KPI không bấm được để đi tới màn liên quan; lỗi tải không nút thử lại; thanh tiến độ không `role="progressbar"`; trạng thái nhiệm vụ chỉ chữ màu, chưa badge; hạn hiển thị thô.
- Đề xuất: rút còn 4 KPI chính + 1 cảnh báo quá hạn nổi bật (theo hướng giảng viên xem phần trăm), KPI bấm được, thêm retry, progressbar semantics, format ngày.

### 2.3 Projects (Nhóm & Dự án)

- Card dự án 2 cột lg, avatar chồng, tiến độ; nhóm dạng danh sách thành viên.
- Chưa ổn: loading chỉ skeleton dự án, phần nhóm hiện “(0)” gây hiểu nhầm; empty dự án không CTA; nhóm không empty state; lỗi vẫn hiện empty; hai form tạo mở đồng thời, toggle thiếu `aria-expanded`, không autofocus, không pending; chưa có nhóm vẫn submit tạo dự án; không validate ngày; form mời không nút hủy, datalist phụ thuộc trình duyệt; cụm 2 nút header không wrap, màn 320px dễ tràn; tên nhóm/mô tả dài không truncate/break-words; danh sách thành viên không giới hạn chiều cao; progress bar thiếu semantics; avatar chồng không tooltip tên.
- Đề xuất: skeleton cả hai section, empty có CTA, chỉ mở một form tại một thời điểm + autofocus, chặn submit khi thiếu nhóm, validate ngày, wrap nút header, line-clamp mô tả, tooltip avatar.

### 2.4 Tasks (Nhiệm vụ)

- Hàng nhiệm vụ giàu thông tin, tab lọc trạng thái cuộn ngang, modal bình luận.
- Chưa ổn: **mức ưu tiên có trong form nhưng không hiện ở danh sách**; quá hạn chưa nổi bật; tiến độ chỉ text %; loading chữ, đổi lọc nhấp nháy toàn danh sách; empty không nút xóa lọc; lỗi chồng empty; người được giao lấy toàn bộ directory, dễ giao nhầm ngoài dự án; ô date bị ép ở mobile; “Duyệt đạt” hiện cả khi chưa nộp, không xác nhận, màu emerald-600 tương phản yếu; modal bình luận thiếu focus trap/Escape, không loading/error riêng (lỗi bị nuốt thành trống), comment dài tràn, mất xuống dòng.
- Đề xuất: hiện badge ưu tiên + thanh tiến độ + nhãn quá hạn đỏ, giới hạn người nhận theo dự án, duyệt chỉ khi đã nộp + xác nhận + emerald-700, hoàn thiện modal, giữ danh sách cũ khi lọc lại.

### 2.5 Upload (Tải tệp lên)

- Form một cột `max-w-4xl`, kéo thả có trạng thái màu, panel thành công chi tiết.
- Chưa ổn nặng nhất: **không loading/error lần tải đầu** — select trống, policy hiện mặc định sai, API lỗi vẫn hiện form như thường; chưa có dự án không empty/CTA; input file `sr-only` tạo điểm Tab vô hình trùng nút chọn tệp; không `accept` theo policy; chọn nhiều tệp sai chỉ báo lỗi tệp cuối; chọn >1 tệp khóa trường mà không giải thích; đang upload vẫn sửa form được; không nút hủy upload/đặt lại; panel thành công phơi SHA/đường dẫn dài, header không wrap mobile; màn giảng viên không H1.
- Đề xuất: loading + error + retry, chặn submit khi chưa có dữ liệu thật, bỏ điểm Tab thừa, `accept` theo policy, báo danh sách tệp bị loại, khóa form khi uploading + nút hủy, thu gọn SHA kèm nút sao chép. Về dài hạn theo CHUC-NANG-HE-THONG.md: bỏ màn Upload độc lập, tải tệp ngay trong nhiệm vụ/dự án/tài liệu.

### 2.6 Repository (Kho lưu trữ)

- Bảng 7 cột quét số liệu tốt, ngày đã format tiếng Việt.
- Chưa ổn: loading/empty/lỗi chồng nhau, không retry; tải xuống không pending; không số kết quả/phân trang/sắp xếp; bảng cuộn ngang lớn trên mobile, không sticky; ô truncate không title; nút “Bản mới” primary lặp mọi hàng gây nhiễu; thanh lọc lệch kích thước với Tasks.
- Đề xuất: tách lỗi/trống + retry, pending khi tải, title cho ô cắt, sticky cột thao tác, số kết quả + phân trang, cân nhắc dạng card trên mobile, giảm primary lặp (chỉ một hành động chính theo ngữ cảnh).

### 2.7 Versions (Lịch sử phiên bản)

- Card dọc hợp với nhiều metadata; diff có ký hiệu +/− không chỉ màu.
- Chưa ổn: empty không phân biệt chưa có dữ liệu với lọc không ra, không nút xóa lọc; feedback đầu trang xa card thao tác; lỗi dùng role status; copy SHA không thông báo cho screen reader, không xử lý lỗi clipboard; nút so sánh chỉ hiện khi đủ 2 bản và nằm đầu trang, chọn quá 2 tự bỏ bản đầu không giải thích; restore/mark official không xác nhận, không pending; modal diff thiếu Escape/focus trap/trả focus, tiêu đề filename dài ép nút đóng, số dòng quá mờ, diff rỗng không thông báo; select tài liệu dài có thể tràn mobile; metadata dài thiếu min-w-0/break-words.
- Đề xuất: thanh so sánh dính (sticky) khi đã chọn, aria-pressed, xác nhận hành động thay đổi dữ liệu, hoàn thiện modal, thông báo copy, empty hai loại kèm xóa lọc.

### 2.8 Activities (Nhật ký hoạt động)

- Đơn giản, đúng tính chỉ đọc; badge chỉ đọc rõ.
- Chưa ổn: **thiếu .catch** — lỗi API thành trạng thái trống gây hiểu nhầm; đổi lọc tải lại cả projects/users không cần thiết; loading thay toàn bảng; filter chỉ aria-label không label hiển thị; không số kết quả/phân trang, nhật ký dài thành bảng rất dài; hiện ID kỹ thuật gây nhiễu; loại hoạt động màu blue như link nhưng không bấm được; bảng mobile cuộn ngang, cột mô tả bị ép.
- Đề xuất: error state + retry, label hiển thị cho filter, chỉ tải lại activities khi lọc, phân trang/tải thêm, bỏ ID, đổi màu loại hoạt động sang badge trung tính.

### 2.9 Members (Đóng góp thành viên)

- Bảng 8 cột số căn phải tốt; chi tiết thành viên phân cấp rõ.
- Chưa ổn: loading chi tiết thay toàn bộ bảng, mất ngữ cảnh/focus; activities trong chi tiết không empty state; nút “Chi tiết” lặp không aria-label theo tên; progress bar thiếu semantics; email dài đẩy bảng; không tìm kiếm/lọc/sắp xếp; trạng thái task trong chi tiết chỉ chữ xám, kém nhất quán; ngày thô; filename truncate không title; nút tải icon 32px không tooltip; quay lại không khôi phục focus/vị trí cuộn.
- Đề xuất: loading cục bộ cho chi tiết, empty đầy đủ, aria-label theo tên, badge trạng thái thống nhất, tìm kiếm + sắp xếp đóng góp.

### 2.10 Admin (Quản trị hệ thống)

- Ba section: cấu hình upload, tài khoản, nhóm; label form thật.
- Chưa ổn: **lỗi tải hiện “Đang tải” vô hạn** (`loading || !data`), không retry; sau mỗi thao tác tải lại toàn trang, mất focus/cuộn; đổi vai trò và khóa tài khoản thực hiện ngay không xác nhận — hành động nhạy cảm; không pending; users/groups rỗng không empty; form extensions không hint định dạng; nút khóa lặp không aria-label theo tên; tài khoản của mình bị khóa thao tác không giải thích; danh sách nhóm không wrap/min-w-0, mobile dễ tràn; spacing lệch các màn khác.
- Đề xuất: tách loading/error/data + retry, cập nhật cục bộ thay vì reload toàn trang, xác nhận đổi vai trò/khóa, hint định dạng, empty state, sửa responsive danh sách nhóm.

### 2.11 Khung chung (App) và Avatar

- Sidebar/drawer/breadcrumb tốt; restoring session hiện màn trắng trống — nên có skeleton/logo để không tưởng treo.
- Drawer mobile thiếu focus trap/Escape; nav item chưa `aria-current`; top bar chỉ một nút tải tệp, chưa có tìm kiếm toàn cục/thông báo (cần khi có tin nhắn realtime).
- Avatar: state lỗi ảnh không reset khi đổi src; alt đọc trùng tên bên cạnh; fallback thiếu role img; chữ initials sm/md cùng cỡ; chưa lazy load.

## 3. Đề xuất theo mức ưu tiên

### P0 — sửa trước (đúng/sai và an toàn thao tác)

1. Admin: tách loading/error, lỗi có nút thử lại, hết “Đang tải” vô hạn.
2. Activities + Upload: thêm error state tải đầu + retry; không biến lỗi thành trống.
3. Phân biệt lỗi/trống mọi màn; lỗi `role="alert"`, thành công `role="status"`, feedback gần nơi thao tác hoặc toast thống nhất có nút đóng.
4. Pending + disable cho mọi submit/hành động; chống bấm đúp.
5. Xác nhận hành động nhạy cảm: đổi vai trò, khóa tài khoản, duyệt đạt, mark official (restore cân nhắc).
6. Focus visible toàn hệ thống: `focus-visible:ring-2 ring-blue-600` cho input/select/button/tab; bỏ điểm Tab vô hình ở Upload.
7. Modal (bình luận, diff, drawer): focus trap, Escape, backdrop, khóa cuộn nền, trả focus.
8. Sửa tràn mobile: nút header Projects wrap, panel thành công Upload wrap, ô date Tasks, comment/modal min-w-0 + break-words, danh sách nhóm Admin wrap.
9. Avatar reset lỗi ảnh theo src.
10. Kiểm chứng nút xem mật khẩu trên giao diện thật (đã có code) và lỗi đăng nhập theo trường.

### P1 — trải nghiệm rõ rệt

1. Design token trong `index.css` (@theme): màu primary/success/warning/danger, radius, chiều cao control 40px, padding card, cỡ chữ meta; component dùng chung Button/Input/Select/Badge/EmptyState/Skeleton/Table.
2. Vùng bấm tối thiểu 36–40px desktop, 44px cảm ứng; nút icon tăng padding.
3. Empty state hai loại (chưa có dữ liệu / lọc không ra) kèm CTA: tạo mới, xóa lọc, sang màn liên quan.
4. Skeleton thống nhất mọi màn; giữ nội dung cũ khi lọc/tải lại, chỉ mờ nhẹ + aria-busy.
5. Form: aria-expanded cho toggle, autofocus, lỗi theo trường, validate ngày, chặn submit khi thiếu dữ liệu nền, giải thích trường bị khóa, accept theo policy.
6. Bảng: scope/caption/min-w, sticky header + cột thao tác, title cho ô truncate, số kết quả, phân trang.
7. Tasks hiện ưu tiên + tiến độ + quá hạn nổi bật; Dashboard rút KPI và cho bấm; Members tìm kiếm/sắp xếp; Versions thanh so sánh sticky.
8. Format ngày tiếng Việt mọi nơi, bỏ ngày hard-code; badge trạng thái thống nhất.
9. Label hiển thị cho filter; progressbar semantics; aria-label theo tên cho nút lặp.

### P2 — tinh chỉnh

1. Line-clamp mô tả, tooltip avatar/tên đầy đủ, thu gọn SHA/đường dẫn kèm sao chép.
2. Tìm kiếm debounce + nút xóa từ khóa; sắp xếp bảng Repository/Members.
3. Avatar nhiều màu deterministic theo tên, lazy load, chỉnh cỡ chữ.
4. Dấu hiệu cuộn ngang cho bảng/tab; hover/shadow nhẹ card bấm được.
5. Dark mode chỉ khi token đã xong; không làm trước P0/P1.

## 4. Thứ tự triển khai đề xuất

1. **Đợt 1 (P0):** trạng thái lỗi/loading/pending, xác nhận hành động nhạy cảm, focus, modal, tràn mobile. Kiểm chứng: chụp màn hình desktop + mobile từng màn, thử bàn phím Tab/Escape.
2. **Đợt 2 (token + component dùng chung):** khai báo token ở index.css, trích Button/Input/Select/Badge/EmptyState/Skeleton, thay dần từng màn để không vỡ layout.
3. **Đợt 3 (P1 theo màn):** Dashboard rút KPI, Tasks ưu tiên/tiến độ, Repository bảng, Versions sticky compare, Members tìm kiếm, Admin cập nhật cục bộ.
4. **Đợt 4 (chức năng mới theo CHUC-NANG-HE-THONG.md):** khóa/lớp, đăng nhập mã sinh viên, tin nhắn realtime, tải tệp trong ngữ cảnh thay màn Upload độc lập — làm trên nền token/component của đợt 2 để giao diện nhất quán ngay từ đầu.
5. **Kiểm chứng mỗi đợt (ui-visual-validator):** chụp trước/sau ở 375px, 768px, 1366px; kiểm tra tương phản, focus, trạng thái trống/lỗi/loading bằng dữ liệu thật và dữ liệu rỗng; không kết luận đạt chỉ từ code.

## 5. Cần Thắng quyết định

- Bỏ đăng ký công khai ở màn đăng nhập (admin cấp tài khoản) hay giữ?
- Dashboard giữ 8 KPI hay rút còn 4 KPI + cảnh báo?
- Màu chính giữ blue-600 hay đổi nhận diện riêng cho DATAHUB?
- Ưu tiên đợt 1 ngay, hay gộp với triển khai khóa/lớp/tin nhắn?
