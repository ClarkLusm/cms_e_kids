#!/usr/bin/env bash
# Runs under Bash on the VPS (or an isolated test fixture).
set -euo pipefail
umask 022

die() { printf '%s\n' "$*" >&2; exit 1; }

[[ "${APP_ROOT:-}" =~ ^(/[A-Za-z0-9._-]+){2,}$ && -d "$APP_ROOT" ]] ||
  die 'APP_ROOT phải là thư mục riêng đã được thiết lập cho CMS.'
[[ "$(realpath -e -- "$APP_ROOT")" == "$APP_ROOT" ]] || die 'APP_ROOT phải là đường dẫn chuẩn, không qua symlink.'
[[ -f "$APP_ROOT/.cms-e-kids-deploy-root" && ! -L "$APP_ROOT/.cms-e-kids-deploy-root" ]] &&
  [[ "$(<"$APP_ROOT/.cms-e-kids-deploy-root")" == cms_e_kids ]] ||
  die 'Thiếu marker .cms-e-kids-deploy-root trong thư mục riêng của CMS.'
[[ "${VPS_HEALTH_URL:-}" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?/$ ||
   "${VPS_HEALTH_URL:-}" =~ ^http://(localhost|127\.0\.0\.1)(:[0-9]+)?/$ ]] ||
  die 'VPS_HEALTH_URL phải là URL gốc HTTPS hoặc HTTP loopback, kết thúc bằng /.'
[[ "${RELEASE_ID:-}" =~ ^[a-f0-9]{40}-[0-9]+-[0-9]+$ ]] || die 'Mã release không hợp lệ.'
[[ "${BUNDLE_SHA256:-}" =~ ^[a-f0-9]{64}$ ]] || die 'SHA-256 không hợp lệ.'
[[ -f "${BUNDLE:-}" && ! -L "$BUNDLE" ]] || die 'Gói CMS không hợp lệ.'

actual_hash=$(sha256sum -- "$BUNDLE")
[[ "${actual_hash%% *}" == "$BUNDLE_SHA256" ]] || die 'Gói CMS trên VPS không khớp SHA-256.'
[[ ! -L "$APP_ROOT/releases" && ! -L "$APP_ROOT/.deploy.lock" ]] || die 'Cấu trúc thư mục triển khai không hợp lệ.'
exec 9>"$APP_ROOT/.deploy.lock"
flock -w 30 9 || die 'Đang có tiến trình triển khai CMS khác.'
mkdir -p -- "$APP_ROOT/releases"
current="$APP_ROOT/current"
old=''
if [[ -L "$current" ]]; then
  old=$(readlink -- "$current")
  [[ "$old" =~ ^releases/[a-f0-9]{40}-[0-9]+-[0-9]+$ && -d "$APP_ROOT/$old" && ! -L "$APP_ROOT/$old" ]] ||
    die 'Symlink current không trỏ vào một release CMS hợp lệ.'
elif [[ -e "$current" ]]; then
  die 'current đã tồn tại và không phải symlink; không ghi đè.'
fi

candidate="releases/$RELEASE_ID"
[[ ! -e "$APP_ROOT/$candidate" && ! -L "$APP_ROOT/$candidate" ]] ||
  die 'Release đã tồn tại; nếu cần thử lại, hãy chạy lại toàn bộ workflow.'
tmp=$(mktemp -d "$APP_ROOT/.deploy.XXXXXXXX")
activated=0
healthy=0
cleanup() {
  local status=$?
  trap - EXIT INT TERM HUP
  if (( activated && !healthy )); then
    if [[ -n "$old" ]]; then
      if ln -s -- "$old" "$tmp/rollback" && mv -Tf -- "$tmp/rollback" "$current"; then
        echo 'Đã phục hồi symlink của bản CMS trước.' >&2
      else
        echo 'Không khôi phục được symlink current; cần xử lý trên VPS.' >&2
      fi
    elif [[ "$(readlink -- "$current")" == "$candidate" ]]; then
      rm -- "$current" || echo 'Không gỡ được current của bản deploy đầu tiên.' >&2
    fi
  fi
  rm -rf -- "$tmp"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

mkdir -- "$tmp/dist"
tar --no-same-owner --no-same-permissions -xzf "$BUNDLE" -C "$tmp/dist"
[[ -z "$(find "$tmp/dist" ! -type f ! -type d -print -quit)" ]] ||
  die 'Gói CMS chỉ được chứa file thường và thư mục.'
[[ -s "$tmp/dist/index.html" && -s "$tmp/dist/cms-release.txt" ]] || die 'Gói CMS thiếu index hoặc marker.'
printf '%s\n' "$RELEASE_ID" > "$tmp/expected"
cmp -s -- "$tmp/expected" "$tmp/dist/cms-release.txt" || die 'Marker trong gói không khớp release.'
chmod -R a+rX -- "$tmp/dist"
mv -T -- "$tmp/dist" "$APP_ROOT/$candidate"
ln -s -- "$candidate" "$tmp/new-current"
# Arm rollback before the atomic switch; an interrupted switch must not leave a broken release live.
activated=1
mv -Tf -- "$tmp/new-current" "$current"

get_exact_200() {
  local url=$1 dest=$2 status
  status=$(curl --silent --fail --noproxy '*' --proto '=http,https' \
    --connect-timeout 3 --max-time 5 --header 'Cache-Control: no-cache' \
    --output "$dest" --write-out '%{http_code}' -- "$url") || return 1
  [[ "$status" == 200 ]]
}

for attempt in {1..5}; do
  if get_exact_200 "${VPS_HEALTH_URL}cms-release.txt?release=$RELEASE_ID" "$tmp/served-release" &&
     cmp -s -- "$tmp/expected" "$tmp/served-release" &&
     get_exact_200 "${VPS_HEALTH_URL}?release=$RELEASE_ID" "$tmp/served-index" &&
     cmp -s -- "$APP_ROOT/$candidate/index.html" "$tmp/served-index"; then
    healthy=1
    echo "Đã xác minh VPS đang phục vụ CMS release $RELEASE_ID."
    exit 0
  fi
  (( attempt == 5 )) || sleep 2
done
die 'Không xác minh được marker và index của bản mới qua HTTP.'
