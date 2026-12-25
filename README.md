# Lịch học Nông Lâm · Khóa 43

Ứng dụng web cài được (PWA) để xem lịch theo ngày cho khóa **K43** của Trường Trung cấp Nông Lâm Nghiệp Bình Dương. Không cần tài khoản. Web và bản cài dùng chung mã nguồn.

## Triển khai miễn phí — GitHub Pages

Bản GitHub Pages là PWA tĩnh. **Không cần thẻ thanh toán, máy chủ Node riêng hay để máy tính chạy.** Tạo kho **Public** trong tài khoản GitHub Free, đưa mã nguồn vào nhánh chính, rồi chọn **Settings → Pages → Source → GitHub Actions**. Trong **Actions**, chạy **Lịch K43 — xuất bản và cập nhật → Run workflow** một lần. Sau đó workflow đọc lại cổng trường từ **00:05 theo giờ Việt Nam** và kiểm tra thêm trong ngày. Xem hướng dẫn đi kèm nếu triển khai bằng hai tệp trên điện thoại.

GitHub có thể xếp hàng chạy trễ hoặc bỏ qua một lượt chạy theo lịch. Nếu repo công khai không hoạt động 60 ngày, GitHub có thể tắt lịch; bật lại trong tab **Actions**. Nút làm mới trên bản Pages tải lại bản lịch đã công bố, không kích hoạt workflow công khai. Chủ repo có thể bấm **Run workflow** để đọc lại nguồn. Các đường dẫn, manifest và service worker đều hỗ trợ dự án nằm dưới `/lich-hoc-k43/`.

## Chạy bản Node trên máy hoặc máy chủ riêng

Yêu cầu Node.js 20.18+ (khuyến nghị Node.js 22).

```bash
npm ci
npm start
```

Mở `http://localhost:3000`. Có thể cấu hình `PORT`. Chạy `npm test` để kiểm tra cách đọc lịch và tính ngày theo múi giờ Việt Nam.

## Sử dụng và cài app

1. Chọn lớp ở **Lớp của bạn**. Ứng dụng lưu lớp bằng bộ nhớ của trình duyệt, nên lần sau mở đúng lớp đó và hiển thị **Lịch hôm nay**. Có thể đổi lớp bất cứ lúc nào. Xóa dữ liệu trang sẽ xóa lớp đã lưu.
2. Chạm ngày để xem từng buổi. Dùng mũi tên để đổi tuần hoặc **Về hôm nay** để trở lại. Nút làm mới kiểm tra lại cổng trường.
3. Để cài trên điện thoại, mở địa chỉ **HTTPS** của bản triển khai ở ngoài khung xem trước. Trên Android, mở bằng Chrome và chọn **Cài đặt ứng dụng** (hoặc **Thêm vào màn hình chính**). Trên iPhone/iPad, mở bằng Safari rồi chọn **Chia sẻ → Thêm vào MH chính**. Đây là PWA, không phải tệp APK/IPA.

## Nguồn và đồng bộ

- Máy chủ đọc biểu mẫu công khai tại [Cổng thông tin đào tạo](https://nln.phanmemdaotao.edu.vn/Pages/Sims/ScheduleOfClass.aspx?pt=4) với bộ lọc **K43**. Giao diện không gọi cổng trường trực tiếp. Cả phía máy chủ và trình duyệt dùng `Asia/Ho_Chi_Minh` (UTC+7) để xác định hôm nay.
- Kết quả chỉ hiển thị khi khoảng ngày do trường trả về trùng đúng tuần yêu cầu. Nếu cổng trường không có lịch của lớp trong một tuần, ứng dụng báo chưa có lịch thay vì tự ghép hoặc lấy từ tuần khác. Giờ tiết cụ thể chỉ hiển thị nếu có trong nguồn; các khoảng sáng, chiều và tối là khung giờ chung của trường.
- **00:05 mỗi ngày (UTC+7)**, tác vụ nền trên máy chủ gửi yêu cầu mới tới cổng trường để lấy lại lịch **tuần hiện tại và tuần kế tiếp** cho K43, kể cả khi không có trình duyệt mở. Nếu máy chủ khởi động sau 00:05, tác vụ kiểm tra khi khởi động. Lịch tuần hiện tại còn được đối chiếu khoảng mỗi 25 phút trong ngày.
- Cả web và app dùng cùng dữ liệu, nhận lịch khi mở, khi trở lại màn hình và định kỳ khi đang xem. Trên giao diện có thời điểm kiểm tra gần nhất. Các yêu cầu trùng tuần được gộp. Nếu cổng trường lỗi, ứng dụng ghi rõ đang xem bản lưu, không đổi thời gian kiểm tra thành công; máy chủ thử lại sau khoảng 5 phút, rồi giãn dần nếu lỗi kéo dài.
- `GET /api/health` cho biết tác vụ nền có bật không, mốc kế tiếp ở dạng ISO UTC và thời điểm lấy thành công của hai tuần. Chạy `npm test` để mô phỏng mốc 00:05, thay đổi lịch và lỗi cổng trường mà không gửi yêu cầu đến trường.
- Lịch đã mở được lưu ở từng trình duyệt. Service worker lưu phần giao diện và một số tuần đã lấy từ nguồn để xem ngoại tuyến; không hiển thị bản cũ như lịch mới. Máy chủ lưu bản đồng bộ ở `data/schedule-cache.json`. Có thể đặt `SCHEDULE_CACHE_PATH` sang bộ lưu trữ bền vững. `NO_BACKGROUND_SYNC=1` chỉ tắt lịch kiểm tra định kỳ trên máy chủ, không tắt truy vấn khi mở trang.

## Triển khai

Chạy `npm ci` rồi `npm start` trên dịch vụ lưu trữ hỗ trợ Node.js, cho phép máy chủ kết nối HTTPS tới tên miền cổng trường. Đặt ở đường dẫn gốc của tên miền và bật HTTPS để cài app. Muốn đồng bộ ngay cả khi không ai mở ứng dụng, giữ tiến trình Node hoạt động liên tục (không ngủ hoặc tạm dừng). Mô phỏng UI trên khung xem trước không thay thế cho việc cài đặt trên thiết bị thật.

Có thể dùng `Dockerfile` nếu nơi lưu trữ hỗ trợ container:

```bash
docker build -t lich-hoc-k43 .
docker run --rm -p 3000:3000 -v lich-hoc-k43-data:/app/data lich-hoc-k43
```

Tại bản triển khai công khai, đặt proxy HTTPS trước container. Chỉ giữ một tiến trình đồng bộ cho cùng bản triển khai để tránh gửi truy vấn trùng tới cổng trường.
