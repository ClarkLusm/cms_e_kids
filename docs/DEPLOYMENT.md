# CI/CD triển khai CMS E-Kids

CMS là ứng dụng Vite tĩnh. [Workflow](../.github/workflows/cicd.yml) dùng GitHub-hosted Ubuntu, Node 24.24.0 và pnpm 11.25.0 để cài theo lockfile, lint, test, kiểm tra script deploy và build. Push và PR **chỉ chạy CI**, dùng URL API giả, không SSH. Deploy chỉ chạy khi chọn **Actions → CMS E-Kids CI/CD → Run workflow → main → bật deploy**, sau khi CI cùng run thành công. Không dùng workflow này để chạy API, đổi cấu hình Nginx, migrate database hay cài service.

## Cấu hình GitHub

Tên biến SSH và cấu hình VPS tương thích với quy ước VPS_* hiện có. Không sao chép giá trị của dự án khác. Tạo environment **production**, chỉ cho nhánh main; đặt SSH secrets ở đó và thêm required reviewers nếu repo hỗ trợ. Approval environment là lớp bảo vệ bổ sung, không thay thế thao tác dispatch chủ động.

| Nơi đặt | Tên | Giá trị |
| --- | --- | --- |
| Production secret | VPS_HOST | Tên DNS hoặc IPv4 của VPS. Fallback: SERVER_HOST. |
| Production secret | VPS_USER | Tài khoản SSH triển khai dành riêng, không cần sudo. Fallback: SERVER_USER. |
| Production secret | VPS_SSH_KEY | Private key cho tài khoản deploy, chỉ cấp quyền cần thiết. Fallback: SERVER_SSH_KEY. |
| Production secret | VPS_KNOWN_HOSTS | Dòng known_hosts OpenSSH đã xác minh bằng kênh tin cậy; port khác 22 dùng cú pháp [host]:port. Không tự tin cậy key vừa quét trên mạng. |
| Production variable | VPS_PORT | Cổng SSH, mặc định 22. Fallback: secret VPS_PORT, rồi SERVER_PORT. |
| Production variable | APP_ROOT | Thư mục riêng đã được chuẩn bị cho CMS, không mặc định và không đặt trùng video-tools. Fallback: secret APP_ROOT. |
| Production variable | VPS_HEALTH_URL | URL gốc của site CMS, có dấu / cuối, không redirect. VD https://cms.example.com/ hoặc http://127.0.0.1:8081/ nếu VPS đã có listener nội bộ dành riêng cho CMS. |
| **Repository variable** | VITE_API_BASE_URL | URL HTTPS công khai trong bundle, đúng API E-Kids, ví dụ https://api.example.com/api. Dùng URL tuyệt đối do client hiện tại yêu cầu. Không đặt token, mật khẩu hay query vào biến này. |

Trường hợp VPS không cho GitHub-hosted runner kết nối SSH, cần cấu hình đường vào/Runners riêng được phê duyệt trước; workflow này không tự mở firewall. Web server cần dùng cấu hình tách riêng cho CMS.

## Chuẩn bị VPS một lần

1. Tạo một thư mục **riêng** do tài khoản VPS_USER được quyền ghi và web server đọc/traverse, ví dụ /srv/cms_e_kids. Không dùng symlink làm APP_ROOT. Đặt file thường .cms-e-kids-deploy-root với dòng cms_e_kids bên trong để chặn deploy nhầm. Cần Bash, OpenSSH/SFTP, GNU coreutils, GNU tar, flock và curl.
2. Cấu hình virtual host của CMS để phục vụ **APP_ROOT/current** ở URL gốc. File tĩnh / và /cms-release.txt phải trả HTTP 200 đúng file, không redirect/biến đổi nội dung. Nên không cache index.html và cms-release.txt; content-hashed assets có thể cache lâu. Nếu có history fallback, chỉ fallback cho route frontend, không chuyển request API/health/artifact lỗi thành index.html. Không để web server dùng đường dẫn này cho site khác.
3. Chưa mở CMS/API quản trị ra Internet khi các điều kiện xác thực/phân quyền của API (N-02) còn thiếu, như [README mục 8](../README.md#8-xác-thực-việc-quan-trọng-nhất-trước-khi-mở-ra-internet). Xác minh CORS/refresh cookie nếu CMS và API khác origin. Job chỉ smoke test file tĩnh, không chứng minh đăng nhập hay quyền API.

Gói deploy chỉ chứa dist: không có mã nguồn, .env, DB hay node_modules. VPS kiểm tra SHA-256, cài vào releases/<commit>-<run>-<attempt> và đổi symlink current atomically dưới khóa. Workflow từ chối ghi đè current nếu đó là thư mục/file thường. Nếu endpoint không phục vụ đúng marker và HTML của release mới, workflow thất bại và khôi phục symlink cũ; lần đầu không có bản cũ thì gỡ symlink mới. Trạng thái rollback HTTP chưa được kiểm tra bởi workflow sau lỗi. Các bản trước được giữ lại để phục hồi, không tự xóa. Để dọn/đổi bản thủ công, xác minh bản cần giữ và dùng cùng khóa .deploy.lock; không sửa khi đang deploy. Khi cần thử lại, chạy lại **toàn bộ workflow** để có mã release/attempt mới, không chỉ chạy lại job deploy.

Kiểm tra local bằng pnpm install --frozen-lockfile, pnpm lint, pnpm test, VITE_API_BASE_URL=https://api.example.invalid/api pnpm build và bash deploy/test-activate-static.sh. Test deploy dùng gói tổng hợp và HTTP loopback, không gọi server thật.

