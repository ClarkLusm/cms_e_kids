#!/usr/bin/env bash
# Invoked by the production job. The VPS receives only the static bundle and activation script.
set -euo pipefail
umask 077

die() { printf '%s\n' "$*" >&2; exit 1; }

for name in VPS_HOST VPS_USER VPS_SSH_KEY VPS_KNOWN_HOSTS VPS_PORT APP_ROOT VPS_HEALTH_URL RELEASE_ID BUNDLE_SHA256; do
  [[ -n "${!name:-}" ]] || die "Thiếu cấu hình triển khai: $name"
done
[[ "$VPS_USER" =~ ^[a-z_][a-z0-9_-]*$ ]] || die 'VPS_USER không hợp lệ.'
[[ "$VPS_HOST" =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ ]] || die 'VPS_HOST không hợp lệ.'
[[ "$VPS_PORT" =~ ^[1-9][0-9]{0,4}$ ]] && (( VPS_PORT <= 65535 )) || die 'VPS_PORT phải từ 1 đến 65535.'
[[ "$RELEASE_ID" =~ ^[a-f0-9]{40}-[0-9]+-[0-9]+$ ]] || die 'Mã release không hợp lệ.'
[[ "$BUNDLE_SHA256" =~ ^[a-f0-9]{64}$ ]] || die 'SHA-256 không hợp lệ.'

bundle=${1:?Cần đường dẫn gói CMS}
[[ -s "$bundle" ]] || die 'Không tìm thấy gói CMS.'
actual_hash=$(sha256sum -- "$bundle")
[[ "${actual_hash%% *}" == "$BUNDLE_SHA256" ]] || die 'Gói CMS tải từ GitHub không khớp SHA-256.'

ssh_dir=$(mktemp -d "${RUNNER_TEMP:-/tmp}/cms-e-kids-ssh.XXXXXXXX")
remote_dir=''
target="$VPS_USER@$VPS_HOST"
opts=(
  -F /dev/null -i "$ssh_dir/id"
  -o BatchMode=yes -o StrictHostKeyChecking=yes -o IdentitiesOnly=yes
  -o "UserKnownHostsFile=$ssh_dir/known_hosts" -o GlobalKnownHostsFile=/dev/null
  -o ConnectTimeout=10 -o ServerAliveInterval=10 -o ServerAliveCountMax=3
)
cleanup() {
  if [[ -n "$remote_dir" ]]; then
    ssh -p "$VPS_PORT" "${opts[@]}" -- "$target" "rm -rf -- '$remote_dir'" || true
  fi
  rm -rf -- "$ssh_dir"
}
trap cleanup EXIT
printf '%s\n' "$VPS_SSH_KEY" > "$ssh_dir/id"
printf '%s\n' "$VPS_KNOWN_HOSTS" > "$ssh_dir/known_hosts"
unset VPS_SSH_KEY VPS_KNOWN_HOSTS

incoming=$(ssh -p "$VPS_PORT" "${opts[@]}" -- "$target" 'mktemp -d /tmp/cms-e-kids-incoming.XXXXXXXX')
[[ "$incoming" =~ ^/tmp/cms-e-kids-incoming\.[a-zA-Z0-9]{8}$ ]] || die 'VPS không trả về thư mục tạm hợp lệ.'
remote_dir="$incoming"
scp -P "$VPS_PORT" "${opts[@]}" -- "$bundle" "$target:$remote_dir/cms-dist.tar.gz"

# Interpolated values become quoted Bash assignments, never remote command text.
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
{
  printf 'APP_ROOT=%q VPS_HEALTH_URL=%q RELEASE_ID=%q BUNDLE_SHA256=%q\n' "$APP_ROOT" "$VPS_HEALTH_URL" "$RELEASE_ID" "$BUNDLE_SHA256"
  printf 'BUNDLE=%q\n' "$remote_dir/cms-dist.tar.gz"
  cat "$script_dir/activate-static.sh"
} | ssh -p "$VPS_PORT" "${opts[@]}" -- "$target" 'bash -se'
