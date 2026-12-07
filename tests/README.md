# Kiểm tra dự án

Bộ test đã rút gọn còn **11 bài**: 6 bài logic/API/build và 5 bài tích hợp. Các test riêng lẻ của từng hiệu ứng, layout cũ và gallery tạm đã được dọn.

## Kiểm tra chính

Chạy từ thư mục gốc, không cần Playwright:

```powershell
node tests/unit/build.mjs
node tests/unit/debt-model.mjs
node tests/unit/debt-cloud-api.mjs
node tests/unit/debt-routing.mjs
node tests/unit/contact-api.mjs
node tests/unit/zalo-chat-id.mjs
```

Các bài này kiểm tra bản build chung, tính tiền/phân bổ và kỳ tất toán, đăng nhập và quyền truy cập API, xung đột phiên bản, tách domain công khai/quản trị và tích hợp Zalo. API dùng dịch vụ giả lập; không gửi tin nhắn hoặc ghi Supabase thật. Chính sách RLS trong database thật cần kiểm tra theo [hướng dẫn Supabase](../apps/debt/SUPABASE_SETUP.md).

## Kiểm tra website

Mở server bằng `npm run dev`. Bài HTTP này không cần Playwright:

```powershell
node tests/browser/server-http.mjs
```

Kiểm tra đủ các trang, file media, HTTP Host và cách ly portfolio/app quản trị. Mặc định `PORTFOLIO_URL=http://127.0.0.1:4173/`; có thể đổi biến này khi dùng preview hoặc cổng khác.

Bốn bài trình duyệt còn lại:

```powershell
node tests/browser/site-assets-browser.mjs
node tests/browser/contact-delivery-browser.mjs
$env:DEBT_URL = 'http://td.localhost:4173/'
node tests/browser/debt-browser.mjs
node tests/browser/debt-cloud-browser.mjs
```

- `site-assets-browser`: mở 8 trang ở desktop/mobile, kiểm tra ảnh, âm thanh, lỗi JavaScript và file thiếu.
- `contact-delivery-browser`: kiểm tra form liên hệ và lỗi gửi; chặn API bằng dữ liệu giả, không gửi tin thật.
- `debt-browser`: kiểm tra bảng, nhập tiền, khôi phục lãi, popup và mobile. Chạy trên server local **chưa cấu hình Supabase thật**.
- `debt-cloud-browser`: giả lập API để kiểm tra đăng nhập, chuyển dữ liệu cũ, hai thiết bị, lỗi lưu và đăng xuất.

## Môi trường trình duyệt

Website không cần Playwright để chạy. Chỉ cài khi cần chạy bốn bài trình duyệt:

```powershell
npm install --prefix "$env:TEMP/portfolio-qa" playwright
$env:PLAYWRIGHT_MODULE = "$env:TEMP/portfolio-qa/node_modules/playwright/index.mjs"
```

Helper dùng Brave tại đường dẫn mặc định trên Windows. Dùng `PORTFOLIO_BROWSER` để chọn trình duyệt khác; nếu không có Brave thì cần Chromium của Playwright.

Ảnh chụp mặc định tắt. Đặt `PORTFOLIO_SCREENSHOTS=1` nếu cần; ảnh được lưu trong `%TEMP%/portfolio-test-artifacts/`, không nằm trong repository. Build/deploy không dùng thư mục `tests/`.
