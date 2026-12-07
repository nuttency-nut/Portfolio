# Thiết lập Supabase + Vercel cho td.anhduy.info

Code đã hỗ trợ đăng nhập email/mật khẩu, lưu kế hoạch và thực trả lên Supabase, chuyển dữ liệu local và kiểm tra xung đột khi hai thiết bị cùng sửa. Chưa tạo tài nguyên hoặc kết nối vào project Supabase thật của em.

Phạm vi đăng nhập được tách riêng:

| Domain | Vercel project / Root Directory | Đăng nhập |
| --- | --- | --- |
| `anhduy.info` và `www.anhduy.info` | Portfolio / thư mục gốc repository | Không, mọi trang portfolio vẫn công khai |
| `td.anhduy.info` | Cùng project Portfolio / thư mục gốc repository | Có, dùng tài khoản Supabase |

Chỉ dùng **một Vercel project, một Production deployment** cho cả hai. `vercel.json` ở thư mục gốc phân luồng theo hostname trước khi tìm file: domain chính mở portfolio, `td.anhduy.info` mở app trả nợ. API trả nợ cũng chỉ cho phép hostname `td.anhduy.info`. Không thêm đăng nhập cho các trang portfolio.

## 1. Chuẩn bị database

Mở đúng project Supabase của em → **SQL Editor → New query**. Dán toàn bộ nội dung file [001_debt_plans.sql](supabase/migrations/001_debt_plans.sql), rồi **Run**.

File này tạo bảng `public.debt_plans`, quyền RLS theo `auth.uid()`, và trigger tăng `revision` mỗi lần lưu. Chạy lại được; không xóa kế hoạch đã có. Mỗi tài khoản có một bản kế hoạch JSON gồm các thẻ, cài đặt, kế hoạch gốc, giao dịch và điều chỉnh thực tế/lãi.

Kiểm tra trong **Table Editor** có bảng `debt_plans` và RLS đã bật. Có thể chạy truy vấn chỉ đọc này:

```sql
select relrowsecurity from pg_class
where oid = 'public.debt_plans'::regclass;

select policyname, cmd, roles from pg_policies
where schemaname = 'public' and tablename = 'debt_plans';
```

Kết quả: `relrowsecurity = true`, có ba policy `debt_select_own`, `debt_insert_own`, `debt_update_own`. Người chưa đăng nhập không có quyền đọc bảng; người đăng nhập chỉ được thao tác dòng của chính họ. App còn giới hạn email bằng `DEBT_OWNER_EMAIL` ở API. [Tài liệu RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

## 2. Tạo tài khoản của em

Trong **Authentication → Users**, dùng **Add user / Create new user** để tạo email và mật khẩu. Xác nhận email cho tài khoản đó (Auto Confirm nếu có). Nếu tài khoản đã tồn tại thì dùng tài khoản hiện có, không cần tạo lại.

Email này phải khớp `DEBT_OWNER_EMAIL` ở bước sau. App không có chức năng đăng ký công khai. Mật khẩu chỉ nhập trên màn hình đăng nhập, không điền vào code, biến môi trường hay gửi qua chat. App dùng đăng nhập email/mật khẩu; không cần OAuth hoặc email magic link. Nếu bật CAPTCHA trong Supabase Auth thì cần tích hợp CAPTCHA trước; bản hiện tại chưa có trường xác minh CAPTCHA. [Tài liệu đăng nhập mật khẩu](https://supabase.com/docs/guides/auth/passwords).

## 3. Lấy URL và publishable key

Mở **Connect** của project Supabase để lấy Project URL và publishable key. Hoặc vào **Settings → API Keys** để lấy key bắt đầu bằng `sb_publishable_`. [Tài liệu lấy key](https://supabase.com/docs/guides/getting-started/api-keys).

Ba biến cần thiết:

```dotenv
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
DEBT_OWNER_EMAIL=email-dang-nhap-cua-em@example.com
```

Không dùng `sb_secret_` hoặc `service_role`. Các giá trị trên chỉ được API server đọc, không được chèn vào bản JavaScript frontend. Phân quyền dữ liệu vẫn dùng JWT của tài khoản đăng nhập và RLS.

## 4. Cấu hình Vercel

Mở **project `portfolio-trananhquoc`** đang dùng cho portfolio. Dùng cấu hình:

| Mục | Giá trị |
| --- | --- |
| Root Directory | Thư mục gốc repository — để trống, không chọn `apps/debt` |
| Framework Preset | Other |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Node.js | 22.x |

`npm run build` xuất cả portfolio và app trả nợ vào cùng `dist/`. Các file app nằm ở `dist/_debt/`, nhưng đường dẫn nội bộ này không được mở trực tiếp trên domain portfolio. Vercel dùng route theo hostname để phục vụ app ở gốc `https://td.anhduy.info/`. [Tài liệu route theo điều kiện](https://vercel.com/docs/project-configuration/vercel-json).

API `/api/debt` có entry point `api/debt.js` tại gốc repository, gọi logic trong `apps/debt/api/debt.js`. Vercel build API riêng; không cần chép API vào `dist`. API liên hệ `/api/contact` của portfolio vẫn giữ nguyên. [Tài liệu Vercel Functions](https://vercel.com/docs/functions/runtimes/node-js).

Vào **Settings → Environment Variables của chính project `portfolio-trananhquoc`**, thêm đủ ba biến ở bước 3 cho **Production**. Nếu trước đây đã điền ở project `debt`, copy cùng các giá trị sang đây. Giữ nguyên các biến Zalo/form đang có. Sau khi push code và thêm biến, chọn **Redeploy** để deployment mới nhận cấu hình. [Tài liệu biến môi trường Vercel](https://vercel.com/docs/environment-variables/managing-environment-variables).

Trong **Settings → Domains** của project `portfolio-trananhquoc`, gắn cả `anhduy.info`, `www.anhduy.info` và `td.anhduy.info` vào Production. `td.anhduy.info` phải kết nối trực tiếp, không đặt Redirect sang domain chính. Nếu subdomain đang thuộc project `debt`, chuyển sang project portfolio; bản ghi CNAME dùng đúng giá trị Vercel yêu cầu cho project portfolio. Nếu đã gắn ở project portfolio thì giữ nguyên. [Tài liệu domain](https://vercel.com/docs/domains/working-with-domains/add-a-domain).

Project `debt` cũ không còn cần để deploy. Sau khi kiểm tra Production mới, ngắt liên kết Git hoặc xóa project `debt` trong Vercel để mỗi lần push chỉ build một project. Việc đổi project deploy không chuyển/xóa dữ liệu trong Supabase; dùng cùng URL/key/tài khoản để giữ nguyên dữ liệu cloud.

Khi mở `https://td.anhduy.info/`, app phải hiện **Đăng nhập**. Chưa đăng nhập thì không hiển thị bảng tài chính. Bản Vercel thiếu biến sẽ báo chưa cấu hình, không âm thầm quay về chế độ local.

Khi mở `https://anhduy.info/` và các trang Project/About/Hobby, portfolio vẫn công khai. URL mặc định `*.vercel.app` của project cũng mở portfolio; muốn kiểm tra app trả nợ thì dùng `td.anhduy.info` hoặc `td.localhost` tại máy.

## 5. Chuyển dữ liệu cũ

### Nếu dữ liệu đang ở td.anhduy.info

Mở đúng trình duyệt/origin đã nhập dữ liệu, đăng nhập sau khi deploy. Nếu cloud chưa có kế hoạch và trình duyệt còn dữ liệu cũ, app hiện nút **Chuyển dữ liệu lên Supabase**. Bấm nút này một lần để chuyển toàn bộ bản hiện có, bao gồm số thực trả và lãi đã sửa. Bản local cũ được giữ lại, không bị xóa.

### Nếu dữ liệu đang ở td.localhost:4173

Từ thư mục `D:\LearningSpace\Portfolio`, tạo file cấu hình local nếu chưa có:

```powershell
if (-not (Test-Path -LiteralPath .\apps\debt\.env.local)) {
  Copy-Item -LiteralPath .\apps\debt\.env.example -Destination .\apps\debt\.env.local
}
```

Điền ba giá trị thật vào `apps/debt/.env.local`, cùng project Supabase như trên Vercel. Khởi động lại `npm run dev`, mở **đúng `http://td.localhost:4173/` trên trình duyệt cũ**, đăng nhập và chọn **Chuyển dữ liệu lên Supabase**. Sau đó mở `https://td.anhduy.info/` và đăng nhập cùng tài khoản để xem dữ liệu đã chuyển.

`localhost`, `td.localhost`, port 4187 và domain thật có localStorage riêng, không tự đọc dữ liệu local của nhau. Chuyển dữ liệu tại đúng nơi đã nhập. Nếu cloud đã có kế hoạch, app dùng bản cloud và không tự ghi đè bằng bản local. Muốn thay bản cloud bằng một file JSON có sẵn thì cần thao tác nhập rõ ràng; app không trộn hai kế hoạch tự động.

### Nếu chỉ có file JSON ban đầu

Đăng nhập khi cloud chưa có kế hoạch, chọn **Nạp kế hoạch của em** và chọn `private/debt-initial.json` hoặc bản JSON đã lưu. Không commit file tài chính lên GitHub. File seed chỉ chứa những gì đã có trong file; các chỉnh sửa mới lưu riêng trên trình duyệt cần chuyển bằng cách ở trên để giữ đủ dữ liệu.

## 6. Kiểm tra sau thiết lập

1. Nhập một số thực trả, bấm ra ngoài; chỉ khi API xác nhận mới hiện “Đã lưu”.
2. Reload trang, kiểm tra số vừa nhập còn nguyên.
3. Mở điện thoại/trình duyệt khác, đăng nhập cùng email; số vừa lưu phải giống nhau.
4. Đổi ngân sách trong Cài đặt, lưu rồi reload; phân bổ và số kỳ phải theo giá trị mới.
5. Đăng xuất; bảng và nút Cài đặt phải biến mất. Chưa đăng nhập thì API dữ liệu trả 401.

Mọi thay đổi trong app tự lưu lên cloud khi xác nhận thành công. Thiết bị khác nhận bản mới khi mở/reload trang; chưa dùng Realtime. Nếu hai thiết bị đang giữ cùng bản cũ, thiết bị lưu sau sẽ nhận thông báo tải lại thay vì ghi đè. Mất mạng hoặc lưu lỗi giữ ô đang nhập, không báo lưu thành công. Không có hàng đợi lưu offline.

## Lỗi thường gặp

| Hiện tượng | Kiểm tra |
| --- | --- |
| Chưa cấu hình kết nối Supabase | Đủ ba biến, đúng môi trường Vercel, key bắt đầu `sb_publishable_`, đã Redeploy |
| Không đăng nhập được | Email khớp `DEBT_OWNER_EMAIL`, đúng mật khẩu, tài khoản đã xác nhận email; kiểm tra Auth logs nếu cần |
| Chưa tải/lưu được dữ liệu | Đã Run SQL, bảng đúng schema `public`, Data API cho phép schema này, project Supabase đang hoạt động |
| Dữ liệu đã thay đổi trên thiết bị khác | Giữ lại số chưa lưu nếu cần rồi reload để lấy bản mới; app không tự ghi đè |
| Local vẫn không có đăng nhập | Kiểm tra `apps/debt/.env.local`, khởi động lại server; local không có ba biến sẽ giữ chế độ local cũ |
| Trang/API 404 trên Vercel | Root Directory phải là gốc repository; deploy cả source và `vercel.json` ở gốc, không upload riêng `dist`; gắn `td.anhduy.info` vào cùng project |

Cookie phiên đăng nhập là HttpOnly, SameSite=Strict và Secure trên Vercel; token không lưu trong localStorage. Không có service key trong app. Đặt lại dữ liệu trong chế độ cloud sẽ đặt lại kế hoạch trên Supabase sau xác nhận, không chỉ trên thiết bị đang dùng. Đây không thay thế việc sao lưu database trong Supabase.

## Kiểm tra code tại máy

```powershell
node tests/unit/debt-model.mjs
node tests/unit/debt-cloud-api.mjs
npm run build:debt
```

Các bài kiểm tra API/UI dùng dữ liệu và dịch vụ giả lập. Việc chạy SQL, xác minh RLS và lưu vào Supabase thật cần thực hiện trong project của em theo các bước trên.
