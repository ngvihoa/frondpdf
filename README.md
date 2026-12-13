# FrondPDF

[FrondPDF](https://frondpdf.vercel.app) là công cụ web tiếng Việt để gộp, tách, sắp xếp và tạo PDF từ ảnh. Tài liệu được đọc và xử lý trong tab đang mở. Vercel chỉ phục vụ mã và tài nguyên tĩnh.

## Phạm vi MVP

- Nhập nhiều PDF, JPG hoặc PNG từ thiết bị bằng nút chọn tệp hoặc kéo thả.
- Xem ảnh thu nhỏ và xem trước từng trang. Đổi thứ tự bằng kéo thả hoặc nút di chuyển. Chọn nhiều trang để xoay hoặc xóa. Hoàn tác và làm lại các thay đổi trang.
- Xuất mọi trang, các trang đã chọn hoặc khoảng trang theo thứ tự đang hiển thị. Xuất một PDF hoặc tách thành nhiều PDF trong một ZIP. Khi xuất ZIP theo khoảng trang, mỗi nhóm cách nhau bằng dấu chấm phẩy hoặc xuống dòng, ví dụ `1–3; 4–6; 7, 9`.
- Chèn JPG/PNG vào tài liệu. Khi xuất, chọn khổ A4 hoặc dùng tỷ lệ và kích thước tương ứng với ảnh.
- Giải phóng phiên bằng nút **Xóa phiên**, tải lại hoặc đóng tab. Tệp đã tải xuống được lưu theo cài đặt trình duyệt.

Bản đầu hỗ trợ PDF thông thường không mã hóa. Giới hạn thử nghiệm là 60 MB mỗi tệp, 150 MB dữ liệu nguồn mỗi phiên, 600 trang trong danh sách và 32 megapixel mỗi ảnh. Undo giữ tối đa 40 mốc thao tác. Các giới hạn giúp giữ mức sử dụng bộ nhớ có thể dự đoán và có thể điều chỉnh sau khi đo trên thiết bị thật. Bản xuất sao chép các trang PDF, nên cấu trúc cấp tài liệu như bookmark, form hoặc chữ ký số có thể mất hoặc thay đổi.

Các tính năng đã cân nhắc cho phiên bản sau gồm xuất trang thành ảnh, đánh số trang, watermark, nén bản scan và OCR tiếng Việt. Che thông tin vĩnh viễn, điền form, hỗ trợ PDF mã hóa và chữ ký số cần tiêu chí kiểm thử riêng.

## Chạy và kiểm thử

Dùng Node.js 24 và trình duyệt desktop cập nhật.

```bash
npm ci
npm run dev
npm run build
npm run preview
```

`npm run preview` phục vụ bản dựng với cùng header bảo mật được cấu hình cho Vercel. Để chạy kiểm thử tự động:

```bash
npx playwright install chromium
npm test
```

Có thể đặt biến `PDF_TOOL_BROWSER_CHANNEL` thành `chrome` hoặc `msedge` để chạy với trình duyệt đã cài sẵn.

## Deploy lên Vercel

Repo `ngvihoa/frondpdf` được kết nối với dự án `frondpdf` trong workspace `ngvihoas-projects`. Vercel nhận thay đổi trên nhánh `main` để build production.

Import repo vào Vercel với Root Directory trỏ đến thư mục chứa `package.json`, hoặc chạy `npx vercel --prod` từ thư mục dự án sau khi đăng nhập. File `vercel.json` chọn Vite, chạy `npm run build` và phục vụ `dist/`. Chọn Node.js 24 trong Project Settings nếu Vercel yêu cầu. Ứng dụng không cần biến môi trường, dịch vụ lưu trữ hoặc Vercel Functions.

Mở URL deployment bằng một tab mới, chờ trang tải xong rồi tắt kết nối mạng. Thử nhập PDF và ảnh, đổi thứ tự, tải PDF và mở bản xuất để kiểm tra.

## Xử lý dữ liệu

PDF.js dựng canvas mà không chạy các hành động hoặc dựng lớp liên kết nhúng trong PDF. pdf-lib sao chép và tạo trang trong một Web Worker. Worker và tài nguyên giải mã đi kèm bản dựng. Content Security Policy của bản production đặt `connect-src 'none'`. Ứng dụng không dùng telemetry, CDN bên thứ ba, lưu trữ trình duyệt hoặc API upload để xử lý tài liệu.

Ứng dụng chỉ đọc tệp do người dùng chọn. Trong phiên, tệp gốc được giữ trong bộ nhớ để có thể hoàn tác. Tải xuống tạo bản sao trên thiết bị. Chính sách đồng bộ thư mục tải xuống và tiện ích trình duyệt nằm ngoài phạm vi của ứng dụng.
