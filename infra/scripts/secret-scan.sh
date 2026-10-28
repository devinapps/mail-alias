#!/usr/bin/env bash
# Quét bí mật trong TOÀN BỘ lịch sử git của repo (SPEC-4/R-05, DSN-1/RZ-81).
# Cách dùng: infra/scripts/secret-scan.sh [thư-mục-repo]   (mặc định: thư mục hiện tại)
# Exit 0: không tìm thấy gì. Khác 0: có phát hiện, hoặc không quét được trọn lịch sử.
# Dùng gitleaks cài sẵn; nếu không có thì chạy image Docker đã ghim phiên bản và digest.
set -euo pipefail

GITLEAKS_IMAGE="zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f"

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
config="$script_dir/../../.gitleaks.toml"
repo="$(cd "${1:-.}" && pwd)"

if ! git -C "$repo" rev-parse --git-dir >/dev/null 2>&1; then
  echo "secret-scan: $repo không phải repo git" >&2
  exit 2
fi

# SPEC-4/R-05: quét toàn bộ lịch sử, nên bản clone nông (thiếu `fetch-depth: 0`) là lỗi.
if [ "$(git -C "$repo" rev-parse --is-shallow-repository)" = "true" ]; then
  echo "secret-scan: repo là bản clone nông (shallow); cần fetch-depth: 0 để quét toàn bộ lịch sử" >&2
  exit 2
fi

# SPEC-4/R-05: có phát hiện thì exit khác 0 (--exit-code 1).
if command -v gitleaks >/dev/null 2>&1; then
  gitleaks git --no-banner --verbose --redact --exit-code 1 --config "$config" "$repo"
elif command -v docker >/dev/null 2>&1; then
  # Quét một bản mirror tạm: git worktree có `.git` là tệp trỏ ra ngoài thư mục được mount,
  # gitleaks trong container khi đó đọc 0 commit và báo "không có gì" (âm tính giả).
  mirror="$(mktemp -d)"
  trap 'rm -rf "$mirror"' EXIT
  git clone --quiet --mirror --no-local "$repo" "$mirror"
  docker run --rm \
    -v "$mirror:/repo:ro" \
    -v "$config:/config/.gitleaks.toml:ro" \
    "$GITLEAKS_IMAGE" git --no-banner --verbose --redact --exit-code 1 --config /config/.gitleaks.toml /repo
else
  echo "secret-scan: cần gitleaks hoặc docker để quét" >&2
  exit 2
fi
