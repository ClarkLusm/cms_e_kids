# Review CMS — 2026-12-12 (code chưa commit)

Người review: agent Claude Sonnet, chỉ đọc. Chưa chạy trên trình duyệt hay với API thật.
Lúc review: `pnpm typecheck`, `lint` (1 cảnh báo), `test` (33/33), `build` đều qua.

## A. Sửa trong CMS (`cms_e_kids`)

### Trước khi dùng
1. **Nút "Ẩn" có thể xóa cứng** — `src/crud/CmsEntityCrudScreen.tsx:124`. Với `soft-delete`, API chạy `DELETE FROM` cho bảng không có `deletedAt` (lessons, topics, paths, quizzes). Chỉ cho DELETE với tài nguyên có `deletedAt`; còn lại không hiện nút ẩn cho tới khi API xong `N-01`.
2. **Ẩn/khôi phục sai** — `CmsEntityCrudScreen.tsx:42,126-166`, `crudUtils.ts:26`. Mặc định PATCH `{isActive:false}`: lessons trả 200 mà không đổi gì; characters/episodes/bosses trả 400. Bỏ giá trị mặc định, mỗi tài nguyên phải khai cách ẩn và khôi phục đúng theo API.
3. **Xóa trống một trường rồi lưu, giá trị cũ vẫn còn** — `crudUtils.ts:130-177`, `CmsEntityForm.tsx:82`. Khi sửa, gửi `null`.
4. **"Tạo mới" ghi đè bản ghi trùng id** — `CmsEntityForm.tsx:91` (POST của API là upsert). Kiểm `GET :id` trước khi tạo.
5. **CORS:** `cmsApiClient.ts:239` gửi `credentials: 'include'` cho mọi request. Chỉ dùng cho `/admin/auth/*`.

### Đăng nhập
6. StrictMode gọi refresh hai lần (`AuthContext.tsx:71-95`): khởi động dùng chung `refreshSession()`; nhiều tab cần `navigator.locks`.
7. Lỗi refresh 503/mất mạng cũng đăng xuất và mất form (`AuthContext.tsx:117`, `App.tsx:22`). Chỉ xóa phiên khi 401/403, không tháo form đang soạn.
8. Đăng xuất lỗi bị nuốt (`AuthContext.tsx:129`): báo cho người dùng, hủy refresh đang chạy.
9. GET ngoài `/admin` không gửi token (`cmsApiClient.ts:161-173,250`): gắn token cho mọi request tới API.

### Khác
10. Tìm kiếm và lọc mục ẩn chỉ trên trang hiện tại (`CmsEntityCrudScreen.tsx:105`).
11. Phản hồi lạ (HTML 200) thành danh sách rỗng (`cmsApiClient.ts:277-289`, `:337`): phải báo lỗi.
12. `env.ts`: bản production thiếu `VITE_API_BASE_URL` phải lỗi khi build, bắt buộc https ngoài máy local. Dev dùng cùng một host (`localhost`, không trộn `127.0.0.1`) để cookie được gửi.
13. Mã lỗi lặp "(400) (400)" (`apiErrors.ts:145-184`, `ApiErrorBanner.tsx:57`).
14. Khung CRUD chưa gắn vào app; `canWrite`/`canHide` mặc định `true` (`CmsEntityCrudScreen.tsx:43`). Mặc định phải là `false`, nối với `hasPermission` và `refreshSession`.
15. Mã quyền dùng `lessons:write` (dấu hai chấm) như README, không dùng `lessons.write`.
16. Trợ năng và chữ: nút trên mỗi dòng cần `aria-label` kèm tên; thông báo "Đã lưu/Đã ẩn"; lỗi trường có `aria-describedby`; lỗi hiển thị bằng tiếng Việt, bỏ chữ dành cho lập trình viên.

### Test
Test dùng mock và đang khẳng định hành vi sai (PATCH `isActive` trên `/topics`, endpoint `/stories` không tồn tại). Sửa theo API thật, thêm test cho mục 1-9.

## B. Việc phía API (không giao cho agent CMS)
- `N-02`: `enableCors` phải khai `origin` cụ thể và `credentials: true` (hiện `main.ts:47` dùng mặc định). Chốt dạng phản hồi của `/api/admin/auth/*`.
- `N-01`: thêm `deletedAt` cho các bảng nội dung; POST nên trả 409 khi trùng id.

## C. Chưa quyết
- Gemini đã tự viết khung CRUD trong khi chưa chọn Refine hay React-Admin. Cần owner chọn trước khi sửa khung.

---

# Review vòng 2 — sau khi Gemini sửa (2026-12-12)

`typecheck`, `lint`, `test` (44/44), build (khi có `VITE_API_BASE_URL`) đều qua.
Đã chạy trên trình duyệt với **API giả**: nhân vật dùng đúng `StoryService` của `api_e_kids`, phần còn lại (auth, lớp học, database) là giả lập trong bộ nhớ. Chưa chạy với API và PostgreSQL thật.

Mục A vòng 1: 13/16 đã sửa. Còn lỗi ở mục 3, 4, 8.

## Sửa trước khi dùng

1. **Tạo nhân vật mới ghi đè nhân vật cũ** (A4 còn sót) — `src/crud/CmsEntityForm.tsx:111-138`. API ưu tiên `dataJson.id` hơn `id` của form, còn CMS chỉ kiểm trùng theo `id` của form. Tái hiện: mã `momo`, JSON chứa `"id":"pip"` → `pip` bị thay nội dung, version 3→4, báo "Đã lưu thành công".
   Sửa: bắt `dataJson.id` trùng mã trên form (hoặc CMS tự điền), dùng cùng giá trị khi "Kiểm tra" và khi kiểm trùng.
2. **Lưu một nhân vật đang ẩn làm nó hiện lại** — `StoryService.save` luôn đặt `deletedAt: null`; form không cảnh báo. Tái hiện với `bubu`: bấm Sửa rồi Lưu, không đổi gì → hết ẩn.
   Sửa: với bản ghi đang ẩn, đổi nút thành "Lưu và hiện lại" và hỏi xác nhận.
3. **Xóa trống ô số rồi lưu → lỗi 500** (phát sinh từ cách sửa A3) — `src/crud/crudUtils.ts:199-207` gửi `null` vào cột `NOT NULL`: `sortOrder` (lớp, chủ đề, bài), `level`, `minXpRequired`, `xpReward` (bài). Nhân vật: để trống `sortOrder` thì giữ số cũ.
   Sửa: khai `nullable` theo từng trường; trường không nhận null thì bắt buộc nhập.

## Nên sửa

4. **Đăng xuất lỗi nhưng báo đã đăng xuất** (A8) — `src/auth/AuthContext.tsx:252-263`. Cookie HttpOnly còn nguyên nên tải lại trang là vào lại. Báo "chưa đăng xuất được" và cho thử lại.
5. **Mất bản đang soạn không hỏi** khi bấm tab khác (`src/app/CmsShell.tsx:177,186`); nút "Hủy" cũng không hỏi.
6. **Lỗi khi lưu nằm ngoài màn hình**: banner ở đầu form, nút Lưu ở cuối (`CmsEntityForm.tsx:379`). Cuộn tới hoặc focus banner.
7. **Test dùng mock nên không bắt được 1-3.** Thêm test cho ba trường hợp này.

## Nhỏ

- "Kiểm tra" báo `missing id` khi JSON không có `id`, dù Lưu vẫn được (đọc code, chưa chạy). Sửa chung với mục 1.
- Tìm kiếm chỉ trong 500 bản ghi đầu, không báo (`CmsEntityCrudScreen.tsx:17`).
- README chưa ghi lệnh cài/chạy/build, chưa ghi lý do tự viết khung CRUD, đầu file vẫn ghi "chưa có code".
- Còn file mẫu của Vite không dùng: `src/assets/*`, `public/icons.svg`.

## Phạm vi chưa làm

Mới có 4 tài nguyên: lớp, chủ đề, bài học, nhân vật. API đã có nhưng CMS chưa có màn: tập truyện, boss (thuộc `C-07`), lộ trình, quiz, tải media.
CMS chưa đăng nhập được vào API thật vì `/api/admin/auth/*` chưa có (`N-02`).

---

# Review vòng 3 — sau khi Gemini sửa vòng 2 (2026-12-12)

`typecheck`, `lint`, `test` (51/51), build đều qua. Thử lại trên trình duyệt với API giả như vòng 2 (chưa chạy với API và PostgreSQL thật).

**Mục 1-3 đã sửa đúng:** `dataJson.id` lệch bị chặn và không gửi POST; nhân vật ẩn phải xác nhận; ô số `NOT NULL` để trống bị chặn tại ô. Mục 5-9 đã làm, trừ các điểm dưới. Cảnh báo tìm kiếm (mục 7), lệnh trong README (mục 8), xóa file mẫu (mục 9) mới kiểm bằng cách đọc code.

## Còn lại

1. **Đăng xuất nhận 401 vẫn coi là xong** (mục 4 còn sót) — `src/auth/AuthContext.tsx:261-266`. Access token hết hạn thì logout trả 401, CMS về màn đăng nhập, nhưng cookie refresh còn nên tải lại trang là vào lại (đã tái hiện). Access token ngắn hạn nên trường hợp này dễ gặp. Phụ thuộc việc API xác thực logout bằng gì (chưa viết). Sửa: gặp 401 thì refresh rồi logout lại; chỉ xóa phiên khi refresh cũng trả 401. Sửa cả comment ở dòng 261.
2. **Cảnh báo "chưa lưu" không tự tắt** — `src/app/CmsShell.tsx:208`. Sửa form → bấm tab khác → bấm Lưu: đã lưu xong mà cảnh báo cùng nút "Bỏ thay đổi và chuyển mục" vẫn còn (đã tái hiện). Sửa: chỉ hiện khi `hasUnsavedChanges`, và xóa `pendingResourceKey` khi form hết thay đổi.
3. **Bỏ qua được bước xác nhận hiện lại** — `src/crud/CmsEntityForm.tsx:278`. Nhấn Enter hai lần là lưu, không cần bấm "Xác nhận lưu và hiện lại" (đã tái hiện). Sửa: khi hộp xác nhận đang mở, submit không gửi gì.

## Nhỏ

- Đăng xuất khi form đang soạn dở không hỏi (đọc code; vòng 2 không yêu cầu).

---

## Review vòng 4 — CMS và API sau khi Gemini sửa vòng 3 (2026-12-12)

**Kết luận:** 7 mục trong prompt đã sửa đúng. Không còn lỗi chặn; còn 1 lỗi nhỏ ở CMS.

### Đã kiểm
- CMS: `typecheck`, `lint` (oxlint), `test` 57/57, `build` đều đạt.
- API: `jest` 99/99, e2e 7/7, `nest build` đạt. `eslint` trên file đã sửa còn 2 lỗi có sẵn từ commit cũ (`a58d25d`).
- Cờ `nullable` trong `src/database/schema.ts` khớp SQL sinh từ `prisma/schema.prisma` (366 cột, 28 bảng).
- Chạy API thật trên PostgreSQL trong bộ nhớ (PGlite): trùng id trả 409 cho classes, paths, topics, lessons, quizzes, characters, story-episodes (kể cả lớp và tập truyện đang ẩn); trùng `classes.code` trả 409; `null` vào cột NOT NULL trả 400 kèm tên trường.
- `scripts/import-story-assets.mjs` chạy hai lần đều được, khôi phục đúng tập đang ẩn. `/media` upsert và `POST /sync/pull` vẫn chạy.
- Trên trình duyệt, CMS nối API thật (đăng nhập admin giả lập qua proxy): logout 401 → refresh → logout lại; cảnh báo tự tắt sau khi lưu; Enter hai lần không lưu; đăng xuất khi đang soạn có hỏi; tạo chủ đề, bài học, khôi phục nhân vật, báo trùng code đều đúng.

### Còn lại
1. ~~Nút "Thử đăng xuất lại" không hỏi khi form đang soạn dở.~~ **Đã sửa (2026-12-12):** `CmsShell.tsx` dùng `handleLogoutClick`; test "Mục 4b" fail trước khi sửa và pass sau đó; `typecheck`, `lint`, 58/58 test, `build` đạt.
2. **Có sẵn, ngoài phạm vi (API):** `POST /tables/classes` với `code` trùng của id khác vẫn trả 500 (`upsert` chưa dịch lỗi ràng buộc).
3. **Owner cần biết khi đánh dấu gạch đầu dòng 409 của `N-01`:** `POST /tables/:table` và `POST /media` vẫn ghi đè theo id (cố ý giữ nguyên).
4. Thay đổi hành vi API: gửi `""` hoặc chữ vào cột số nay trả 400 (trước đó `""` thành 0).

### Chưa kiểm
- PostgreSQL thật trên server và `prisma migrate`.
- Đăng nhập admin thật (`N-02` chưa làm).
