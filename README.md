# cms_e_kids — Trang quản trị (back-office) của E-Kids

> **Trạng thái (2026-12-14):** đã khởi tạo khung nền tảng **Vite + React + TypeScript (`pnpm`)**: cấu hình `VITE_API_BASE_URL`, lớp gọi API, màn đăng nhập theo đặc tả `/api/admin/auth/*` và khung CRUD tự viết tạm thời cho 6 tài nguyên (lớp, chủ đề, bài học, nhân vật, tập truyện, boss).
> Mục ghi **"đã chốt"** là quyết định của owner. Mục ghi **"đề xuất"** là chưa được owner chốt; gặp chỗ cần chọn mà chưa có quyết định thì dừng và hỏi, không tự đoán.
> Phần "đã có" ở bảng module bên dưới nói về **API** (`api_e_kids`); `/api/admin/auth/*` phía API chưa triển khai (`N-02`).

## 1. Repo này làm gì

`cms_e_kids` là **trang quản trị web** để đội ngũ E-Kids quản lý toàn bộ phía vận hành của app học tiếng Anh E-Kids (Flutter, lớp 1–5, offline-first):

- **Học liệu:** nhân vật, tập truyện, boss, lớp, lộ trình, chủ đề, bài học, từ vựng, quiz, hình ảnh/âm thanh.
- **Vận hành:** bot thi đấu, cấu hình, thông báo, tình trạng hệ thống.
- **Khách hàng:** tài khoản phụ huynh, hồ sơ bé, đơn hàng/gói trả phí.
- **Dữ liệu:** **số liệu tổng hợp** về việc dùng app (không xem dữ liệu học của từng bé).
- **Hệ thống:** người dùng quản trị, vai trò/quyền, nhật ký thao tác.

Bé và phụ huynh không bao giờ chạm vào CMS.

CMS **không có cơ sở dữ liệu riêng** và **không nói chuyện trực tiếp với app**. Mọi thứ đi qua API:

```
cms_e_kids (web, React)  ──HTTP──▶  api_e_kids (NestJS + Prisma)  ──▶  PostgreSQL (VPS)
                                            ▲
                                app Flutter e_kids kéo dữ liệu qua /api/sync/pull
```

Ba repo anh em, để cạnh nhau cùng cấp thư mục:

| Repo | Vai trò |
|---|---|
| `e_kids` | App Flutter cho bé và phụ huynh. Chứa toàn bộ tài liệu thiết kế/kế hoạch (`docs/`) |
| `api_e_kids` | Backend NestJS + Prisma + PostgreSQL. CMS và app đều gọi API này |
| `cms_e_kids` | **Repo này**: giao diện quản trị |

## 2. Công nghệ

| Mục | Quyết định |
|---|---|
| Nền tảng | **Web** (đã chốt). Không làm app di động |
| Khung | **React + TypeScript + Vite** (đã chốt) |
| Trình quản lý gói | `pnpm` (đề xuất, cùng với `api_e_kids`) |
| Khung admin/bảng/form | Đề xuất dùng một khung có sẵn (Refine hoặc React-Admin) để khỏi tự viết CRUD, phân trang, lọc, phân quyền ở giao diện. Chưa chốt, chọn khi khởi tạo và ghi lý do vào README |
| Ngôn ngữ giao diện | **Tiếng Việt**. Nhãn trường có thể giữ tên tiếng Anh của API |
| Host | Bản build là file tĩnh nên host ở đâu cũng được (chưa chọn) |

Mọi giá trị trong bản build web là **công khai**. Không đặt khóa bí mật nào trong CMS (xem mục 8).

## 3. Nguyên tắc

1. **Server mới là nơi chặn quyền.** CMS ẩn/hiện nút theo quyền cho dễ dùng, nhưng mọi lệnh đều phải được API kiểm tra lại. Không tin giao diện.
2. **Dữ liệu trẻ em: tối thiểu và chỉ xem tổng hợp.** Đây là điều owner đã chốt: phần "Dữ liệu" chỉ có **số liệu tổng hợp**. CMS không có màn xem tiến độ, điểm rank, lịch sử học của từng bé, và không sửa những thứ đó.
3. **Ẩn thay vì xóa cứng** nội dung (`isActive`/`deletedAt`), để app không mất tham chiếu tiến độ đã lưu.
4. **Mọi lệnh ghi đều có nhật ký** (ai, lúc nào, sửa gì).
5. **Không đặt khóa bí mật trong CMS.** Bản build web là công khai.
6. **Không xử lý tiền trong CMS.** CMS chỉ xem và đối soát đơn hàng; không nhập số thẻ, không gọi cổng thanh toán.
7. **Module phải thêm được mà không sửa lõi.** Phân quyền và khung CRUD làm sao để thêm một module mới chỉ là đăng ký thêm quyền và màn hình (xem mục 5).

## 4. Bản đồ module

Mã task nằm ở `e_kids/docs/tasks/TASKS.md`. Cột "API" là hiện trạng thật của `api_e_kids` ngày 2026-12-12.

### 4.1 Hệ thống (làm trước, mọi module dựa vào)
| Chức năng | API | Ghi chú |
|---|---|---|
| Đăng nhập admin | Chưa có guard admin | Mục 8 |
| Người dùng quản trị, vai trò, quyền | Chưa có | Mục 5 |
| Nhật ký thao tác (xem, lọc) | Chưa có | Mục 6 |
| Khung CRUD chung | — | Danh sách có tìm/lọc/phân trang; form tạo/sửa; hiển thị lỗi 400 (kèm danh sách lỗi) và 409 (còn nơi đang dùng); ẩn thay vì xóa; cho chèn khối riêng vào form (xem trước, kiểm tra) |
| Trường JSON có kiểm tra | — | Nhiều nội dung lưu dạng JSON (`contentJson`). Có nút "Kiểm tra" gọi API trước khi lưu |

### 4.2 Học liệu
| Chức năng | API | Task |
|---|---|---|
| **Nhân vật, tập truyện, boss** | `/api/characters`, `/api/story-episodes`, `/api/bosses`, có `POST …/validate`, tự tăng `version`, không cho xóa khi còn tập dùng (409) | `C-07` |
| **Lớp, lộ trình, chủ đề, bài học, quiz** | `/api/classes`, `/api/paths`, `/api/topics`, `/api/lessons`, `/api/quizzes` | `N-01`, `N-02`, `N-04` |
| **Từ vựng, quan hệ chủ đề–lộ trình** | Bảng `vocabulary_items`, `path_topics` (hiện chỉ qua `/tables`; cần endpoint riêng có kiểm tra) | `N-01` |
| **Hình ảnh, âm thanh** | `POST /api/media/upload` (đẩy lên Cloudinary, lưu metadata vào bảng `media`), `/api/media` | `ART-W4` |
| **Bộ từ, cảnh `find_object`, chant `rhythm`** | Chưa có | phần còn lại của `C-07` |

Ghi chú:
- `N-01` (chưa làm): các bảng nội dung cần `version`, `updatedAt`, `deletedAt`; mỗi lần lưu từ CMS tăng `version`. CMS hiển thị và tôn trọng các trường này.
- Script nạp nội dung có sẵn: `api_e_kids/scripts/import-story-assets.mjs`, `api_e_kids/scripts/import-kid-vocabulary.mjs` (+ `resources/kid_vocabulary.json`). CMS có thể thêm nhập từ file sau.
- CMS Vite + React có ba mục Nhân vật, Tập truyện và Boss. Mở **Xem trước** để đọc nội dung bản đang soạn mà không ghi dữ liệu. **Kiểm tra** dùng điểm cuối `/validate` tương ứng; báo cáo chỉ áp dụng cho đúng JSON và mã đã gửi. Tập truyện hiển thị cả các nhánh theo thứ tự từ bước đầu.
- Lưu tập truyện và boss chuyển JSON qua API đã có; phiên bản và thông tin dẫn xuất do máy chủ quản lý. Sửa bản đã ẩn yêu cầu xác nhận trước khi lưu hiện lại. Khi API báo boss còn được tập truyện sử dụng, mục đó vẫn hiện và CMS hiển thị lỗi.
- Quyền `story-episodes:read/write` và `bosses:read/write` là quy ước giao diện, phụ thuộc phân quyền thực ở N-02. QA dùng API giả lập, không kiểm chứng đăng nhập hoặc dữ liệu production.

### 4.3 Vận hành
| Chức năng | API | Task |
|---|---|---|
| **Bot thi đấu 1v1** | `/api/versus/bots` (đề xuất, chưa có) | `V-05-CMS` (sau `V-05`, `N-02`) |
| Cấu hình thi đấu (khoảng ghép, thời gian chờ, giới hạn bot mỗi ngày) | Chưa có | `V-05` |
| Thông báo/cờ tính năng/bảo trì | Chưa có, chưa có task | Chưa nằm trong phạm vi, cần owner chốt trước |
| Tình trạng hệ thống (API sống, hàng đợi quét ảnh, lỗi) | Chưa có | Chưa có task |

Bot: admin tạo/sửa/tắt bot (biệt danh, avatar, độ khó dễ/trung bình/khó, điểm rank ban đầu, lớp áp dụng, bật/tắt). Bot trông như một bé bình thường; điểm bot tự đổi sau mỗi trận do server. CMS **chỉ sửa điểm ban đầu**. Cần danh sách đủ dài (đề nghị vài chục) trước khi bật thi đấu. Chi tiết: `e_kids/docs/versus/02_ranked_matchmaking.md` mục 6.

### 4.4 Khách hàng
Trạng thái dữ liệu hiện tại quyết định module này làm được đến đâu:

| Chức năng | Hiện trạng | Cần gì |
|---|---|---|
| **Tài khoản phụ huynh** | Đang nằm ở **Supabase Auth**; đã chốt chuyển sang bảng `accounts` của API (nhóm `AUTH`). API hiện chỉ lưu `parentUserId` ở `parent_child_links` và `parent_scan_jobs` | Endpoint admin liệt kê/tìm tài khoản, làm sau `AUTH-01` và `AUTH-04`. Email hiển thị **che bớt**, không bao giờ trả bản băm mật khẩu hay token |
| **Hồ sơ bé** | Bảng `parent_child_links` có `childId`, `avatarId`, `classId`, `linkedAt`. Có chú thích "tên bé không lưu trên server (giảm dữ liệu)" | CMS chỉ hiện những trường đó. **Cần rà** bảng `child_profiles` vì có cột `name`; xác nhận app có đồng bộ tên lên server không, và nếu có thì CMS **không hiển thị** |
| **Đơn hàng / gói trả phí** | **Chưa có gì** trong API và app (không có model, không có cổng thanh toán) | **Đã chốt (2026-12-12):** không thanh toán trong app, mua gói trên website của dự án. Còn thiếu: mô hình gói, cổng thanh toán của website, cách làm cho iOS (xem `REL-06` trong `TASKS.md`), rồi thiết kế bảng đơn hàng. Đến lúc đó CMS mới làm màn xem/đối soát |
| **Hỗ trợ** (khóa/mở tài khoản, xóa dữ liệu theo yêu cầu phụ huynh) | Chưa có | Thiết kế riêng, có lý do và nhật ký, cần người am hiểu pháp lý xem trước |

Quy tắc: chỉ xem là mặc định; mọi lần xem thông tin đầy đủ (không che) được ghi vào nhật ký. Dữ liệu cá nhân ở Việt Nam, nhất là của trẻ em, bị quản lý chặt (Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 và Nghị định 356/2025/NĐ-CP, hiệu lực từ 01/01/2026, thay Nghị định 13/2023/NĐ-CP), nên **cần người am hiểu pháp lý xem lại trước khi mở module này** cho người dùng thật.

### 4.5 Dữ liệu (số liệu tổng hợp)
**Đã chốt:** chỉ số liệu tổng hợp, không xem từng bé.

- Ví dụ chỉ số (đề xuất): số tài khoản phụ huynh, số hồ sơ bé, số bé hoạt động mỗi ngày/tuần, số bài/quiz hoàn thành, bài hay từ có tỷ lệ sai cao (để biên tập lại nội dung), số trận thi đấu, tỷ lệ trận có bot.
- Tính **ở server** từ các bảng như `lesson_progress`, `quiz_attempts`, `word_mastery`, `xp_events`; API chỉ trả số tổng hợp, không trả từng dòng của bé.
- Đề xuất: không hiển thị nhóm quá nhỏ (ví dụ dưới 5 bé) để không suy ra được từng bé.
- Xuất file chỉ cho số tổng hợp.
- Cần một nhóm endpoint thống kê riêng (chưa có, chưa có task).

### 4.6 Chưa nằm trong phạm vi
- Danh mục thế giới/địa điểm/nhiệm vụ/asset có phiên bản (`A-16` trong `adventure_world_roadmap.md`, ưu tiên P3, cần owner duyệt).
- Chỉnh tiến độ học hay điểm rank của một bé cụ thể.

## 5. Phân quyền (đề xuất — owner yêu cầu thiết kế để scale được)

Nguyên tắc: **gắn quyền vào hành động, không gắn vào vai trò cố định trong code.** Nhờ vậy thêm module hay vai trò mới không phải sửa guard.

- Mỗi hành động có một mã quyền dạng `tài-nguyên:hành-động`, ví dụ `lessons:write`, `story:validate`, `bots:write`, `customers:read`, `customers:read_unmasked`, `stats:read`, `audit:read`, `admins:manage`.
- **Vai trò** là một tập quyền, tạo và sửa được trong CMS (không cứng trong code). Gợi ý vai trò mẫu: Chủ sở hữu (mọi quyền), Biên tập nội dung (học liệu), Vận hành (bot, cấu hình), Hỗ trợ khách hàng (xem khách hàng, xem không che nhưng có nhật ký), Chỉ xem (số liệu).
- Lưu ở cơ sở dữ liệu của API: người dùng quản trị, vai trò, quan hệ vai trò–quyền, quan hệ người dùng–vai trò. **Không** dùng danh sách email trong biến môi trường làm nguồn phân quyền (chỉ dùng được cho tài khoản chủ sở hữu đầu tiên lúc khởi tạo).
- API: một `AdminAuthGuard` xác thực token, rồi một decorator khai báo quyền cho từng endpoint (ví dụ `@RequirePermission('bots:write')`). Thêm module mới = khai báo thêm quyền ở endpoint mới.
- CMS: nhận danh sách quyền của người đăng nhập từ API, ẩn/hiện menu và nút theo quyền. Server vẫn kiểm tra lại.
- Quyền nhạy cảm (`customers:read_unmasked`, `admins:manage`) chỉ gán cho rất ít vai trò và luôn ghi nhật ký.

## 6. Nhật ký thao tác (đề xuất)

- Mỗi lệnh ghi và mỗi lần xem dữ liệu cá nhân không che ghi một dòng: `adminId`, thời điểm, hành động, loại và id đối tượng, trước/sau (hoặc tóm tắt thay đổi), kết quả.
- Không sửa, không xóa được từ CMS. Chỉ có quyền `audit:read` để xem và lọc.
- Do **API** ghi (không do CMS tự báo), để không giả mạo được.
- Không ghi mật khẩu, token, nội dung ảnh quét.

## 7. API liên quan (`api_e_kids`, tiền tố `/api`)

| Nhóm | Endpoint | Ghi chú |
|---|---|---|
| Nội dung học | `/classes`, `/paths`, `/topics`, `/lessons`, `/quizzes` — `GET`, `GET :id`, `POST`, `PATCH :id`, `DELETE :id` | Đã có |
| Truyện | `/characters`, `/story-episodes`, `/bosses` — CRUD như trên + `POST …/validate` | Đã có |
| Media | `/media` (CRUD metadata), `POST /media/upload` (multipart) | Đã có |
| Bảng chung | `/tables`, `/tables/:table`, `/tables/:table/:id` — CRUD chung cho **28 bảng trong danh sách cho phép** (`api_e_kids/src/database/schema.ts`) | Cửa dùng cho đồng bộ/công cụ. **CMS không dùng**: ghi vào đây không qua kiểm tra nội dung và hiện không có đăng nhập |
| Đồng bộ | `POST /sync/pull` | App dùng |
| Phụ huynh | `parent-auth`, `parent-children`, `parent-scan` | Có `ParentAuthGuard`, dành cho app phụ huynh. **Không dùng cho CMS** |
| Thi đấu (app) | `/versus/challenges` | Dành cho app |
| **Quản trị** | `/admin/...` (đề xuất): người dùng quản trị, vai trò, nhật ký, khách hàng, thống kê, bot | **Chưa có.** Mọi lệnh sau guard có quyền và nhật ký. Đây là nhóm endpoint CMS dùng cho việc mới |

Swagger của API cho danh sách đầy đủ (chạy API rồi mở trang tài liệu).

## 8. Xác thực (việc quan trọng nhất trước khi mở ra Internet)

- **Hiện trạng:** `api_e_kids` **chưa có guard admin và chưa có giới hạn tần suất**. Các endpoint ghi nội dung (`/lessons`, `/quizzes`, `/topics`, `/paths`, `/classes`, `/tables`, `/media`, …) **không yêu cầu đăng nhập**. `/tables` còn đọc/ghi được cả bảng dữ liệu của bé (`child_profiles`, `word_mastery`, …). Phải chặn trước khi đưa máy chủ lên Internet.
- **Đã chốt (2026-12-12): tự viết đăng nhập trong API, không dùng Supabase.** Đặc tả: `e_kids/docs/auth/01_own_auth.md`. Phần dưới là đề xuất chi tiết cho `N-02`:
  - CMS đăng nhập qua `/api/admin/auth/*`; tài khoản admin **tách riêng** với tài khoản phụ huynh. Access token ngắn hạn gửi bằng `Authorization: Bearer`; refresh token trong cookie `HttpOnly; Secure`, không lưu `localStorage`.
  - Đăng xuất (đề xuất cho `N-02`): `/api/admin/auth/logout` xác thực bằng cookie refresh token và thu hồi được cookie/chuỗi refresh token ngay cả khi access token đã hết hạn.
  - Server kiểm tra token rồi tra **bảng người dùng quản trị + vai trò + quyền** (mục 5), không dùng danh sách email cứng. Tài khoản chủ sở hữu đầu tiên tạo bằng script chạy trên server.
  - Đọc nội dung công khai chỉ-đọc có thể giữ cho app; mọi lệnh **ghi** và mọi endpoint `/admin/...` cần guard và quyền.
  - Giới hạn tần suất, và khóa đăng nhập sau nhiều lần sai.
- **Không dùng một khóa tĩnh nhúng trong CMS**: ai mở CMS cũng lấy được khóa đó.
- CMS không giữ khóa nào. Khóa ký token và chuỗi kết nối database chỉ nằm trên server.

## 9. Cấu hình và chạy

Biến môi trường CMS (Vite chỉ đưa vào bản build các biến bắt đầu bằng `VITE_`, và chúng **công khai**, nên chỉ để giá trị công khai; sao chép từ `.env.example` sang `.env` và **không commit `.env`**):

```bash
VITE_API_BASE_URL=http://localhost:3000/api
```

> Lưu ý: môi trường dev dùng cùng host `localhost` (không trộn `127.0.0.1`) để trình duyệt gửi cookie đăng nhập. Bản build production **bắt buộc** khai báo `VITE_API_BASE_URL` và dùng `https://` khi trỏ ngoài máy cục bộ.

Chạy CMS (trong repo `cms_e_kids`, dùng `pnpm`):

```bash
pnpm install
pnpm run dev
pnpm run typecheck
pnpm run lint
pnpm test
VITE_API_BASE_URL=http://localhost:3000/api pnpm run build
```

Trên Windows PowerShell (khi build production):

```powershell
$env:VITE_API_BASE_URL='http://localhost:3000/api'; pnpm run build
```

Chạy API để CMS gọi (trong repo `api_e_kids`, dùng `npm`, cần PostgreSQL và `.env`):

```bash
npm ci
npm run prisma:generate
npm run db:push
npm run start:dev
```

Không commit `.env`. API cần cho phép CMS gọi (CORS với `origin` cụ thể và `credentials: true`) từ địa chỉ của CMS.

### Kiểm tra luồng nháp và duyệt Quiz

- Chạy CMS với API thử nghiệm có module quiz draft, migration và phiên admin của
  `api_e_kids`. Không dùng tài khoản phụ huynh hoặc mock bearer trên production.
- Phân quyền tài khoản: `quizzes:read` (danh sách, chi tiết), `quizzes:write`
  (kiểm tra tệp, nhập nháp, sửa, gửi duyệt), `quizzes:review` (duyệt, trả về kèm lý do),
  `quizzes:publish` (xuất bản riêng). Cấp quyền đọc cùng các quyền xử lý cần thiết;
  `lessons:read` thêm gợi ý mã bài học. Quyền và trạng thái vẫn cần được API kiểm tra.
- Vào **Quiz**, chọn `quiz-bank.authoring.json` có `schema_version: e-kids.quiz-authoring.v1`,
  bấm **Kiểm tra tệp** rồi **Nhập bản nháp**. Giới hạn 1.000 câu, 2 MiB. Kiểm tra
  chỉ đọc; lỗi định dạng phải sửa trước khi nhập, thiếu bài học/URL có thể
  bổ sung ở bản nháp. Mã bản nháp trùng sẽ không ghi đè; hãy mở câu đã nhập để
  sửa. Tệp payload cũ của `quiz_api_payloads.py` dùng API tạo từng câu, không phải
  gói nhập của CMS và không đi qua quy trình duyệt này.
- Trước khi kiểm tra, có thể bật **Gắn hàng loạt URL và bài học** để chọn các tệp ánh
  xạ đã điền. Tệp ảnh có `{"assets":[{"asset_id":"qa1000_single_choice_001","url":"https://…"}]}`
  (hoặc `uploads` cùng cấu trúc); âm thanh có `{"audio":{"mã_audio":"https://…"}}`
  (hoặc bản đồ mã → URL); bài học có `{"lessons":{"single_choice":"mã_bài_học"},"lesson_ids_by_draft":{"mã_câu":"mã_bài_học_khác"}}`.
  ID theo câu ưu tiên hơn ID nhóm. Mục trống không gắn, mã ánh xạ trùng hoặc URL
  không hợp lệ dừng trước khi gửi; mục ảnh chỉ dùng thiết kế không được gắn.
  Không đổi file gốc, không tạo URL hoặc xác minh URL bằng yêu cầu mạng từ trình
  duyệt. Các cờ kích hoạt trong tệp ánh xạ không được áp dụng.
- Mở một câu, chọn mã bài học thật và thay các tham chiếu `$asset`/`$audio` trong
  **Nội dung JSON** bằng URL HTTPS thật rồi **Lưu bản nháp**. **Gửi duyệt**, dùng
  tài khoản có quyền duyệt để duyệt hoặc trả về; sau đó dùng quyền xuất bản
  để xác nhận xuất bản một câu **mới**. Sửa sau khi duyệt đưa câu về nháp.
- Chạy `pnpm test src/app/__tests__/quizDrafts.test.tsx` để kiểm thử giao diện
  với phản hồi API giả lập. Test này không nhập dữ liệu thật, không kiểm chứng
  triển khai production hoặc xác nhận app đã tải ảnh cloud/sync quiz. Mỗi dạng
  quiz cần được xác minh renderer, âm thanh và đồng bộ trên ứng dụng trước khi
  coi nội dung mới là đã dùng được trong game.

## 10. Quy tắc nội dung và dữ liệu (vì người dùng cuối là trẻ em)

- Nội dung học bằng **tiếng Anh**, giải thích/giao diện bằng **tiếng Việt**.
- Câu tiếng Anh ngắn, đúng, có nghĩa tiếng Việt; độ khó phù hợp lớp. **Người lớn đọc lại** trước khi bật cho bé.
- Không thông tin đời thực của người hay trẻ em (tên thật, trường, tuổi, địa chỉ) trong biệt danh bot, lời thoại hay ví dụ.
- Không nội dung gây sợ hoặc "thua/sai rồi" nặng nề; sai thì nhân vật phản ứng nhẹ nhàng (quy tắc chung của app).
- Không đưa dữ liệu cá nhân vào nhật ký, log lỗi, ảnh chụp màn hình hay ví dụ trong tài liệu.

**Thư viện media:** `media:read` cho danh sách và sao chép mã; `media:write` cho tải lên ảnh/âm thanh không rỗng. Chỉ dùng học liệu công khai được phép, không dùng ảnh, giọng nói hoặc dữ liệu cá nhân. CMS không xem trước URL bên ngoài hoặc dùng thông tin Cloudinary trực tiếp. CMS không tự gửi lại nếu kết quả POST chưa rõ; kiểm tra danh sách trước khi bấm lại. Chưa gắn mã vào học liệu, chưa thử Cloudinary thật và chưa triển khai với quyền N-02.

## 11. Thứ tự làm và checklist

**Giai đoạn 1 — Nền tảng và học liệu**
- [ ] Khởi tạo Vite + React + TypeScript, chọn khung admin, thêm `.gitignore` (có `.env`), commit đầu tiên.
- [ ] Owner chốt cách đăng nhập admin (`N-02`); API thêm `AdminAuthGuard`, bảng người dùng quản trị/vai trò/quyền, decorator quyền, nhật ký.
- [ ] Đăng nhập + khung CRUD chung + trường JSON có kiểm tra + màn quản lý người dùng quản trị/vai trò.
- [x] Nhân vật, tập truyện, boss (xem trước/kiểm tra) — giao diện C-07 đã có, đã kiểm thử với dữ liệu mẫu.
- [ ] C-07 còn bộ từ, cảnh `find_object` và chant `rhythm`, chờ hợp đồng API.
- [ ] Nội dung học: lớp, lộ trình, chủ đề, bài, từ vựng, quiz — sau `N-01`.
- [x] Thư viện ảnh/âm thanh: danh sách, lọc, phân trang, tải lên học liệu công khai và sao chép mã do API cấp. Kiểm thử với API giả lập.
- [ ] Gắn `mediaId` vào học liệu và xác minh quyền ở môi trường thật sau N-02.

**Giai đoạn 2 — Vận hành**
- [ ] Quản lý bot thi đấu — `V-05-CMS` (sau `V-05` và `N-02`).
- [ ] Cấu hình thi đấu; (nếu owner duyệt) thông báo, cờ tính năng, tình trạng hệ thống.

**Giai đoạn 3 — Khách hàng và dữ liệu**
- [ ] Rà `child_profiles.name`, chốt dữ liệu CMS được hiện về hồ sơ bé.
- [ ] Owner chốt mô hình gói và cổng thanh toán của website (đã chốt: không thanh toán trong app), rồi mới thiết kế bảng đơn hàng.
- [ ] Màn tài khoản phụ huynh/hồ sơ bé/đơn hàng (chỉ xem, che bớt, ghi nhật ký).
- [ ] Thống kê tổng hợp (endpoint riêng, ngưỡng nhóm tối thiểu, xuất file tổng hợp).
- [ ] Người am hiểu pháp lý xem lại trước khi mở cho người dùng thật.

**Chung**
- [ ] Cập nhật README này (lệnh chạy, cấu trúc thư mục, khung đã chọn) sau khi có code.

## 12. Tài liệu tham chiếu (repo `e_kids`)

- `CLAUDE.md` — quy tắc chung, ranh giới giữa các repo.
- `docs/plan_v2.md` — bức tranh tổng thể; mục CMS: nhân vật, tập truyện, bộ từ.
- `docs/tasks/TASKS.md` — `C-07`, nhóm `N` (đồng bộ nội dung), `V-05`/`V-05-CMS`.
- `docs/characters/README.md` — cách thêm nhân vật và tập truyện.
- `docs/versus/02_ranked_matchmaking.md` — thiết kế rank, ghép cặp, bot.
- `api_e_kids/README.md` — chạy API, danh sách endpoint, Cloudinary.
