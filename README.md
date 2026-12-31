# Lịch học · Khóa 43 và Khối 10

[Xem lịch và cài app](https://dodat43h.github.io/lich-hoc/). Đây là công cụ tra cứu độc lập, cài được dưới dạng PWA, không cần tài khoản.

1. Chọn một lớp ở **Khóa 43** và một lớp ở **Khối 10** (10A10, 10A11, 10A12, 10A13, 10A14). Sau khi chọn đủ hai lớp, lịch hôm nay hiện chung, sắp theo buổi và gắn nhãn cho từng lớp. Nếu đã lưu lớp K43 trước đó, không phải chọn lại.
2. Chọn ngày hoặc dùng mũi tên để xem tuần khác. **Hôm nay** được tính theo giờ Việt Nam (UTC+7). Để chỉ xem K43, trong danh sách Khối 10 chọn **Chỉ xem Khóa 43**.
3. Cài trên Android bằng Chrome → menu → **Cài đặt ứng dụng**. Trên iPhone/iPad dùng Safari → **Chia sẻ → Thêm vào MH chính**. Web và app cài dùng cùng dữ liệu và lưu lựa chọn trên thiết bị.

## Widget màn hình chính

[Cài widget Android hoặc iPhone/iPad](https://dodat43h.github.io/lich-hoc/widget/). Widget có nhãn lớp riêng, các tiết kèm phòng học theo giờ Việt Nam và mở trang lịch đầy đủ khi chạm vào. Dữ liệu công khai được tạo chung với web tại `data/widget-v1.json`; tên lớp được lưu trên thiết bị, không gửi lên máy chủ. Có thể ghép hai lớp (ví dụ `43H+10A12`) hoặc chỉ xem một lớp Khóa 43 (ví dụ `43H`). Widget hoạt động như stack 2 trang **Hôm nay ‹ › Ngày mai**: Android bấm mũi tên trên widget để đổi trang; iOS thêm widget Scriptable thứ hai với Parameter `tomorrow` rồi kéo chồng lên widget thứ nhất để vuốt đổi ngày. Trên web, vuốt ngang bảng ngày cũng đổi ngày tương tự.

- **Android 8+**: cài APK đã ký từ trang trên, mở **Widget Lịch học**, lưu lớp rồi bấm **Thêm vào màn hình chính**. Nếu launcher (như Xiaomi/HyperOS) không hiện bảng ghim tự động, nhấn giữ màn hình chính → **Tiện ích (Widget) → Tiện ích Android → Lịch học hôm nay**.
- **iOS/iPadOS 15.5+**: dùng Scriptable miễn phí; nhập tệp `.scriptable`, chạy **Lịch học hôm nay** và chọn lớp. Thêm widget Scriptable cỡ vừa rồi chọn script này. iOS và Android có thể hoãn lần làm mới để tiết kiệm pin. Android có nút làm mới trên widget; iOS có thể chạy script để xem trước dữ liệu vừa lấy.
- Mã nguồn widget ở `widgets/`. Tạo lại gói Scriptable bằng `node scripts/make-ios-widget.mjs`. APK dùng SDK 35 và Build Tools 35.0.0; `widgets/android/build-apk.sh` cần khóa ký riêng, không đưa vào kho. Giữ nguyên khóa ký khi nâng cấp APK để Android giữ lựa chọn và widget đã cài.

## Nguồn và ngày áp dụng

- **Khóa 43:** [Cổng đào tạo Nông Lâm](https://nln.phanmemdaotao.edu.vn/Pages/Sims/ScheduleOfClass.aspx?pt=4), chỉ bộ lọc K43. Bảng lịch chỉ được nhận cho đúng tuần ghi trên nguồn. Các khung giờ sáng, chiều và tối ở chân trang là của nguồn này.
- **Khối 10:** [Tra cứu lịch lớp trên VietSchool](https://vietschool.vn/thoikhoabieu/tracuuthoikhoabieu/001063d7-0000-0000-0000-000000000000/2). Chỉ lấy bảng lịch của **10A10–10A14** có mã khối 10. Không đọc lịch của lớp ngoài danh sách, danh sách học sinh hoặc mục tra cứu cá nhân. Lịch tuần áp dụng từ ngày VietSchool công bố, thay khi một bản mới có hiệu lực. Nguồn chỉ ghi buổi/tiết, không ghi giờ; app không dùng khung giờ K43 cho Khối 10. Lịch tuần lặp có thể chưa phản ánh thông báo nghỉ hoặc đổi riêng từng ngày. Không dự đoán lịch xa chưa được công bố.
- Bảng ngày ghi riêng tình trạng của hai nguồn và thời điểm lấy được lịch. Một nguồn lỗi không làm ẩn lịch của nguồn kia. Bản lưu không được đánh dấu là lịch mới nếu chưa kiểm tra lại được.

## GitHub Pages — không cần thẻ hay máy tính chạy

Repo công khai dùng **Settings → Pages → Source → GitHub Actions**. Workflow [Lịch Khóa 43 và Khối 10 — xuất bản và cập nhật](https://github.com/DoDat43H/lich-hoc/actions/workflows/lich-hoc.yml) kiểm tra cả hai nguồn từ **00:05 giờ Việt Nam**, có thêm lượt trong ngày, kể cả khi không ai mở app. App tải bản công bố khi mở, quay lại hoặc kết nối mạng. Nút làm mới tải lại bản đã công bố; người quản trị chọn **Run workflow** để đọc lại nguồn ngay. GitHub có thể xếp hàng chạy trễ hoặc yêu cầu bật lại lịch sau 60 ngày repo công khai không hoạt động.

```bash
npm ci
npm test
npm run build:pages -- --no-fetch   # dùng bản dữ liệu lưu sẵn, không gửi yêu cầu đến trường
npm run build:pages                 # kiểm tra lại hai nguồn và dựng dist/
```

Đặt `PAGES_BASE_URL` bằng đường dẫn HTTPS của Pages nếu cần đọc bản đã công bố trước đó để giữ lịch cũ. `dist/` hỗ trợ đường dẫn con như `/lich-hoc/`. Service worker lưu tài nguyên giao diện và bản khởi tạo, không dùng chúng thay cho lượt tải bản công bố mới. Phần dữ liệu đã tải được lưu để xem khi mất mạng.

## Tuỳ chọn: chạy máy chủ Node.js

Yêu cầu Node.js 20.18+ (khuyến nghị Node.js 22). Chạy `npm ci` và `npm start`, mở `http://localhost:3000` (đổi cổng qua `PORT`). Cách này không cần dùng cho website GitHub Pages. Máy chủ Node hoạt động liên tục mới có thể đọc định kỳ kể cả khi không có học sinh mở web.

- `GET /api/schedule?date=YYYY-MM-DD` trả tuần K43; `GET /api/grade10` trả dữ liệu lớp khối 10 và ngày áp dụng. `check=0` chỉ đọc bản lưu; có thể yêu cầu `refresh=1` trong giới hạn tránh gửi yêu cầu dồn dập tới nguồn. `GET /api/health` ghi tình trạng đồng bộ nền và dấu thời gian của hai nguồn.
- Bộ lưu trên đĩa nằm tại `data/schedule-cache.json` (K43), `data/grade10-cache.json` (Khối 10). Có thể đặt `SCHEDULE_CACHE_PATH` và `GRADE10_CACHE_PATH` sang chỗ lưu bền vững. `NO_BACKGROUND_SYNC=1` tắt kiểm tra nền, không tắt truy vấn khi mở trang.
- Khi dùng Docker, đặt proxy HTTPS trước container để hỗ trợ cài PWA. Chỉ chạy một tiến trình đồng bộ cho mỗi bản triển khai.
