# Sổ trả nợ — td.anhduy.info

App có source riêng, dùng chung một bản build/Production với portfolio. Domain chính mở portfolio công khai; subdomain `td.anhduy.info` mở app trả nợ có đăng nhập. Giao diện quản trị tham khảo Bloomé CRM: hệ màu đen trắng, số tiền dùng xanh lá/đỏ theo trạng thái, một bảng theo tháng/kỳ, hover mở 4 thẻ, nhập trực tiếp số thực trả và lãi; cài đặt là popup chia tab, không cuộn dọc. Phạm vi hiện tại: thẻ tín dụng, kế hoạch, thực trả; chưa làm phần ăn uống.

**Thiết lập cloud:** xem [SUPABASE_SETUP.md](SUPABASE_SETUP.md) để tạo bảng/RLS, tài khoản, ba biến môi trường Vercel và chuyển dữ liệu cũ. App dùng Supabase Auth và API `/api/debt` trên Vercel; không cần service key.

## Chạy và nạp dữ liệu

Từ thư mục Portfolio:

```powershell
npm run dev
```

Mở `http://td.localhost:4173/`; cùng server này, `http://localhost:4173/` vẫn mở portfolio. Lệnh `npm run dev:debt` vẫn dùng được nếu muốn server độc lập ở `http://localhost:4187/`.

Chọn **Nạp kế hoạch của em**, chọn `D:\LearningSpace\Portfolio\private\debt-initial.json`. File này được khởi tạo từ đặc tả của em và bị Git bỏ qua; không nằm trong web deploy. Không có khoản thanh toán giả. Nếu không dùng file, chọn Tự thiết lập 4 thẻ và điền số dư.

Khi đã cấu hình Supabase, cần đăng nhập và dữ liệu được lưu theo tài khoản. Thiết bị khác tải bản mới khi mở/reload; chưa dùng Realtime hoặc lưu offline. Lần đầu có thể chuyển bản local lên cloud bằng nút xác nhận; không tự ghi đè cloud bằng dữ liệu cũ. LocalStorage cũ giữ nguyên làm bản dự phòng. API kiểm tra revision để chặn ghi đè từ thiết bị đang giữ bản cũ, và dùng cookie HttpOnly cho phiên đăng nhập. Không có liên kết ngân hàng, không chứa số thẻ đầy đủ.

Chỉ trên localhost khi chưa điền biến Supabase, app giữ cách lưu localStorage cũ. Khi đó mỗi trình duyệt/origin có dữ liệu riêng, xóa dữ liệu trình duyệt sẽ mất bản chưa sao lưu. Bản deploy/public host thiếu cấu hình sẽ báo lỗi thay vì tự mở chế độ local. Màn hình chính vẫn không có các nút sao lưu/nhập/CSV; bản JSON cũ có thể nạp ở màn hình khởi tạo.

## Đưa lên subdomain

Chỉ dùng **project portfolio hiện tại**, Root Directory là gốc repository, Framework Preset = Other, build `npm run build`, output `dist`. `vercel.json` ở gốc phân luồng theo hostname; không tạo project riêng cho app trả nợ.

Trong cùng project gắn `anhduy.info`, `www.anhduy.info` và `td.anhduy.info` vào Production; không redirect subdomain trả nợ về domain chính. Thêm ba biến Supabase vào chính project này và giữ nguyên biến Zalo. Nếu DNS bên ngoài Vercel, tạo CNAME `td` tới giá trị Vercel cung cấp cho project portfolio. Chưa tự cấu hình DNS/deploy từ phiên làm việc này.

Build Production tại máy: `npm run build` xuất cả 8 trang portfolio và các file app vào `dist/_debt/`. Chỉ các file giao diện/logic, icon web/iPhone và 4 logo được copy cho app; SQL, biến môi trường, tài liệu và dữ liệu riêng không được copy. API entry point `api/debt.js` gọi logic bên trong app và chặn host ngoài subdomain. `npm run build:debt` chỉ giữ để kiểm tra app riêng ở `apps/debt/dist/`, không phải cấu hình deploy thứ hai.

Icon Màn hình chính iPhone dùng `apple-touch-icon.png` 180×180, xuất từ favicon dấu tích hiện có và được khai báo trong HTML. Tên shortcut cố định là “Admin”. Sau khi deploy, mở trang bằng Safari và thêm lại vào Màn hình chính để lấy icon mới. Icon được phục vụ trước đăng nhập, không cần web manifest hoặc thay đổi chế độ mở ứng dụng.

## Bảng và quy tắc tính

- Bảng tổng có sáu cột: tháng MM/YYYY, số kỳ từ 1, đầu kỳ, lãi, khoản trả và cuối kỳ. Hover để mở bốn thẻ; bấm mũi tên để giữ mở hoặc dùng trên điện thoại. Hàng tổng chỉ xem; bấm ô ở hàng chi tiết để sửa đúng một thẻ. Bấm ra ngoài tự lưu số đã thay đổi; nếu chưa thay đổi thì hủy mà không ghi dữ liệu. Enter để ghi, Escape để bỏ thay đổi. Không có thanh nút Hủy/Lưu cho ô tiền.
- Đầu kỳ 1 lấy từ số dư của từng thẻ trong Cài đặt → tab ngân hàng → Thông tin. Từ kỳ 2, đầu kỳ = cuối kỳ thực tế trước đó + chi tiêu thêm của đúng thẻ/kỳ; bấm ô đầu kỳ để sửa riêng phần cộng thêm, nhập 0 hoặc reset để xóa. Cuối kỳ = max(0, đầu kỳ + lãi hiệu lực − khoản thực trả). Không tự coi kế hoạch là khoản đã thanh toán, kể cả ở kỳ tương lai. Số liệu thực tế tương lai nối tiếp từ các số đã nhập; phần kế hoạch mô phỏng trả theo ngân sách.
- Cột Lãi có số thực tế và dòng kế hoạch cho từng thẻ lẫn tổng kỳ. Lãi làm tròn từng thẻ/tháng; lãi năm quy đổi /12. Trước mốc thay đổi đầu kỳ, giữ cách tính mặc định đã có. Khi đổi đầu kỳ 1 hoặc cộng chi tiêu từ kỳ 2, tính lại kế hoạch từ dư đầu kỳ thực tế mới: lãi, tối thiểu, phân bổ ưu tiên, cuối kỳ và ngày tất toán; không đổi các kỳ trước mốc đó. Kể từ mốc thay đổi, lãi tự tính của các kỳ tiếp theo dựa trên dư đầu kỳ thực tế. Lãi nhập tay (kể cả 0) vẫn giữ; reset trả về số lãi hệ thống tính mới. Kế hoạch có thể kéo dài thêm, tối đa 600 kỳ. Thêm chi tiêu ở kỳ sau ngày tất toán cũ vẫn được đưa vào kế hoạch mới. Không cần cập nhật SQL hay xóa dữ liệu hiện có.
- Ngân sách trả mỗi tháng chỉnh được trong Cài đặt → Chung; 7.000.000 chỉ là giá trị mặc định. Lưu ngân sách mới tự tính lại phân bổ và kỳ tất toán, không cần chọn “Chốt lại kế hoạch gốc”. Phân bổ khoản tối thiểu lần lượt theo ưu tiên 1 → 4. Khi ngân sách đủ tổng tối thiểu, trả đủ tối thiểu cả bốn thẻ rồi dồn phần dư theo cùng thứ tự ưu tiên; không phân bổ quá gốc+lãi. Khi ngân sách thiếu, thẻ ưu tiên trước nhận tối đa khoản tối thiểu, thẻ tiếp theo nhận phần còn lại đến khi hết tiền, các thẻ sau nhận 0. Bảng vẫn báo thiếu khoản tối thiểu. Kỳ tất toán chỉ trả số còn lại, không chi vượt ngân sách.
- Trong bảng, số thực tế là dòng chính, kế hoạch và % chênh lệch là dòng nhỏ. Mũi tên và phần trăm màu xanh lá khi tăng, đỏ khi giảm đứng trước chữ “Kế hoạch”, áp dụng cả khoản trả, lãi và cuối kỳ. Phần trăm = (thực tế − kế hoạch) / kế hoạch × 100, làm tròn một chữ số thập phân. Kế hoạch bằng 0 hiển thị “—”, không chia cho 0; tooltip vẫn giữ số tiền chênh lệch. Kỳ tương lai chưa nhập dữ liệu chỉ hiển thị mốc kế hoạch.
- Đổi ngân sách tự cập nhật kế hoạch; các số thực trả, lãi đã sửa, số dư và quy tắc thẻ của bản gốc vẫn được giữ. Muốn lập lại toàn bộ mốc so sánh theo thông tin thẻ mới, chọn “Chốt lại kế hoạch gốc khi lưu” và xác nhận. Cài đặt chia tab Chung/4 ngân hàng; từng ngân hàng chia Thông tin và Lãi & thanh toán. Chuyển tab vẫn giữ các giá trị chưa lưu.
- Dữ liệu vẫn dùng version 1; key local cũ là `td-debt:v1` để chuyển bản cũ. Các trường bổ sung: `baseline` (settings/cards gốc), `actualOverrides`, `interestOverrides` và `openingAdditions` (month/cardId/amount). Bản v1 chưa có các trường này được bổ sung khi đọc; lần lưu tiếp theo ghi cấu trúc đầy đủ. Cloud lưu payload này trong `debt_plans.data` theo user, với `revision` riêng. Không xóa dữ liệu cũ khi nâng cấp.
- Các giao dịch cũ trong `payments` được cộng theo tháng. Sửa số tổng thực trả sẽ ghi `actualOverrides` cho thẻ/kỳ tương ứng; các giao dịch gốc vẫn giữ nguyên trong bản sao lưu. Số 0 nhập rõ ràng cũng là một điều chỉnh hợp lệ. Dữ liệu lưu gồm số thực trả hiệu lực và mốc gốc.
- Bảng kết thúc đúng kỳ tất toán của kế hoạch theo ngân sách đang cài đặt; không kéo dài theo ngày hiện tại hoặc theo khoản thực trả. Bản ghi ngoài khoảng kỳ vẫn được giữ trong dữ liệu lưu, không bị xóa. Giới hạn tính 600 kỳ; nếu chưa tất toán trong giới hạn này sẽ có thông báo. Khoản trả vượt dư nợ được giữ trong số thực trả, cuối kỳ về 0; không tự chuyển dư sang thẻ khác. Lãi theo tháng chưa mô phỏng phí/giao dịch mới/lãi theo ngày của sao kê.

Kiểm tra: `node tests/unit/debt-model.mjs`, `node tests/unit/debt-cloud-api.mjs`, `node tests/browser/debt-browser.mjs` và `node tests/browser/debt-cloud-browser.mjs` (cấu hình Playwright theo `tests/README.md`). Test dùng dữ liệu/dịch vụ giả lập, không gửi dữ liệu thật ra ngoài.

Ô tiền dùng định dạng hàng nghìn `1.234` ngay khi nhập, nhưng JSON vẫn lưu số nguyên `1234`. Số 0 tự trống khi focus và trở lại khi rời ô nếu chưa thay đổi. Popup đóng bằng nút, Escape hoặc bấm ngoài; các thay đổi chưa lưu được bỏ qua. Icon đặt lại vẫn yêu cầu xác nhận trước khi xóa dữ liệu.

Hover có chờ mở 110ms, chờ thu 220ms và chuyển động chiều cao/độ mờ 500ms, lệch nhẹ giữa các hàng. Quay lại trong lúc thu sẽ hủy đóng. Sửa ô không tự ghim tháng; nhập xong bằng Enter hoặc bấm ngoài rồi rời chuột sẽ thu lại. Mũi tên tháng vẫn ghim thủ công cho thao tác chạm/bàn phím. Reduced motion mở/đóng ngay.
