#!/bin/sh
# Triển khai một bản lên MỘT môi trường, chạy TRÊN EC2 của môi trường đó qua SSM Run Command (DSN-1/DEC-09, CMP-16,
# SPEC-4/R-04). Pipeline gọi nó qua infra/scripts/ssm-run.sh, không SSH.
#
#   remote-deploy.sh deploy --env=<env> --image=<repo@sha256:digest> --bundle=<thư mục chứa infra/>
#                           --aws-region=<region> --log-group=</env/...> --support-contact=<địa chỉ>
#   remote-deploy.sh ops --env=<env> <release-state|live-check> [tham số của lệnh]
#
# deploy: <bundle>/infra là cây tệp của ĐÚNG bản này trong version control (compose, Caddyfile, infra/config/<env>.yaml,
# script). Thứ tự (kiểm trước, đổi sau; bước nào lỗi thì dừng, exit khác 0, bản đang chạy chưa bị đổi gì):
#   1. kiểm tham số và gói cấu hình (định dạng digest, tên env, đủ tệp, không liên kết tượng trưng)
#   2. đăng nhập ECR bằng role của EC2 (cấu hình đăng nhập chỉ nằm trong thư mục tạm, xóa khi thoát) và `docker pull`
#      theo digest
#   3. trong chính image mới: config-check tệp cấu hình của bản, đọc web.origin và http.body_limit_bytes bằng
#      loadConfig (schema zod, không đọc YAML bằng sed): API_URL = web.origin của chính tệp cấu hình, SITE_ADDRESS là
#      host của nó, MAX_BODY_BYTES là http.body_limit_bytes; chạy thử web-static-entrypoint.sh trên tmpfs để mọi lỗi
#      đầu vào (API_URL, SUPPORT_CONTACT_EMAIL) lộ ra trước khi đổi gì
#   4. lấy bí mật từ SSM SecureString `/<env>/secrets/database-url` (xem dưới)
#   5. áp migration bằng migrate-cli của image mới TRƯỚC khi chuyển container: migration chỉ theo kiểu expand-contract
#      (DSN-1/RZ-79) nên bản đang chạy và bản trước vẫn đọc được dữ liệu; migration lỗi thì dừng ở đây
#   6. chép TOÀN BỘ <bundle>/infra đè lên $ROOT/infra (SPEC-4/AC-14: giá trị sửa tay trên máy bị đè lại bằng giá trị
#      trong version control; chép đè mọi tệp, không so thời gian sửa, không xóa trước)
#   7. `docker compose up -d` với đủ biến BẮT BUỘC của infra/compose/docker-compose.yml; Caddy phụ thuộc web-static
#      `service_completed_successfully` nên `up` lỗi khi web-static lỗi (không cần --wait)
#   8. ghi digest vừa chạy vào $ROOT/state/current-image (cho lệnh `ops`)
# Nếu `up` lỗi sau bước 6 thì cấu hình trên máy đã là của bản mới: đường khôi phục là chạy lại deploy với digest và gói
# của bản trước (workflow rollback).
#
# ops: chạy lệnh vận hành trong image đang chạy ($ROOT/state/current-image) với cấu hình $ROOT/infra/config/<env>.yaml;
# mã thoát của lệnh là mã thoát của script (release-state, live-check: 0 đạt, 1 lỗi, 2 dùng sai).
#
# Bí mật (SPEC-4/R-05): DATABASE_URL đọc từ SSM vào biến của shell, chỉ đi tới docker qua môi trường tiến trình
# (`-e DATABASE_URL` không kèm giá trị, export trong subshell), không nằm trong đối số của lệnh nào, không ghi ra đĩa,
# không có .env. Không `set -x`, không in `docker compose config` (lộ DATABASE_URL), thông báo lỗi là chuỗi cố định.
#
# Lựa chọn của người làm (DSN-1 chưa chốt, cần owner xác nhận):
#   - tên tham số mật khẩu DB: /<env>/secrets/database-url, giá trị là cả chuỗi kết nối postgres://
#   - AWSLOGS_REGION, AWSLOGS_GROUP, SUPPORT_CONTACT_EMAIL là tham số của deploy vì schema cấu hình (strict) không có
#     khóa nào cho chúng; log group phải nằm dưới /<env>/ (khớp quyền logs của role EC2)
#   - region của aws CLI (ECR, SSM) lấy từ host registry của image (IAM mẫu dùng cùng một <aws-region>)
#   - web.origin phải là https, không cổng (Compose chỉ publish 80 và 443)
#   - $ROOT mặc định /opt/mail-alias, đổi bằng MAIL_ALIAS_ROOT (dùng cho test)
set -eu
LC_ALL=C
export LC_ALL
umask 022

ROOT=${MAIL_ALIAS_ROOT:-/opt/mail-alias}
PROJECT=mail-alias
AWS_TIMEOUTS='--cli-connect-timeout 10 --cli-read-timeout 30'

fail() {
  printf 'remote-deploy: %s\n' "$1" >&2
  exit 1
}

# matches <giá trị> <regex ERE>: khớp trọn một dòng; giá trị nhiều dòng luôn bị từ chối.
matches() {
  case $1 in
    *'
'*) return 1 ;;
  esac
  printf '%s\n' "$1" | grep -Eq "$2"
}

IMAGE_RE='^[0-9]{12}\.dkr\.ecr\.[a-z0-9-]+\.amazonaws\.com/[a-z0-9]+([._/-][a-z0-9]+)*@sha256:[0-9a-f]{64}$'
ARG_RE='^[A-Za-z0-9_@+=:,./-]{1,200}$'

matches "$ROOT" '^/[A-Za-z0-9._/-]{1,200}$' || fail 'MAIL_ALIAS_ROOT không hợp lệ'

check_env() { matches "$1" '^[a-z][a-z0-9-]{0,31}$' || fail '--env không hợp lệ'; }
check_image() { matches "$1" "$IMAGE_RE" || fail 'image phải có dạng <ecr-registry>/<repo>@sha256:<64 hex thường>'; }

# Region của aws CLI = region trong host registry của image: 123456789012.dkr.ecr.<region>.amazonaws.com
region_of() {
  r=${1%%/*}
  r=${r#*.dkr.ecr.}
  printf '%s' "${r%%.*}"
}

# Chạy một container một lần, bỏ mọi capability. Nơi không cần mạng thì tự thêm --network none.
docker_run() {
  docker run --rm --cap-drop ALL --security-opt no-new-privileges:true "$@"
}

# SPEC-4/R-05: đọc bí mật vào biến của shell; stderr của aws bị bỏ vì có thể kèm giá trị.
fetch_database_url() {
  # shellcheck disable=SC2086  # AWS_TIMEOUTS cố ý tách từ
  DATABASE_URL=$(aws ssm get-parameter --name "/$1/secrets/database-url" --with-decryption --query Parameter.Value \
    --output text --region "$(region_of "$2")" $AWS_TIMEOUTS 2>/dev/null) || DATABASE_URL=''
  matches "$DATABASE_URL" '^postgres(ql)?://[^[:space:]]+$' || fail "không lấy được bí mật /$1/secrets/database-url hoặc giá trị không phải chuỗi kết nối PostgreSQL"
}

do_deploy() {
  env='' image='' bundle='' aws_region='' log_group='' support=''
  for arg in "$@"; do
    case $arg in
      --env=*) env=${arg#--env=} ;;
      --image=*) image=${arg#--image=} ;;
      --bundle=*) bundle=${arg#--bundle=} ;;
      --aws-region=*) aws_region=${arg#--aws-region=} ;;
      --log-group=*) log_group=${arg#--log-group=} ;;
      --support-contact=*) support=${arg#--support-contact=} ;;
      *) fail 'tham số không được biết' ;;
    esac
  done

  # 1. Kiểm đầu vào trước khi gọi docker hay aws.
  [ -n "$env" ] && [ -n "$image" ] && [ -n "$bundle" ] && [ -n "$aws_region" ] && [ -n "$log_group" ] && [ -n "$support" ] ||
    fail 'thiếu tham số bắt buộc (--env, --image, --bundle, --aws-region, --log-group, --support-contact)'
  check_env "$env"
  check_image "$image"
  matches "$aws_region" '^[a-z]{2}(-[a-z]+)+-[0-9]$' || fail '--aws-region không hợp lệ'
  matches "$log_group" "^/$env/[A-Za-z0-9_./-]{1,200}\$" || fail "--log-group phải nằm dưới /$env/"
  case $log_group in *..*) fail '--log-group không hợp lệ' ;; esac
  matches "$support" '^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$' || fail '--support-contact không hợp lệ'
  matches "$bundle" '^/[A-Za-z0-9._/-]+$' || fail '--bundle phải là đường dẫn tuyệt đối'
  [ -d "$bundle/infra" ] || fail 'gói cấu hình không có thư mục infra'
  config_file=$bundle/infra/config/$env.yaml
  for required in "$bundle/infra/compose/docker-compose.yml" "$bundle/infra/caddy/Caddyfile" "$config_file"; do
    [ -f "$required" ] || fail "gói cấu hình thiếu ${required#"$bundle"/}"
  done
  [ -z "$(find "$bundle/infra" -type l)" ] || fail 'gói cấu hình có liên kết tượng trưng'

  work=$(mktemp -d "${TMPDIR:-/tmp}/remote-deploy.XXXXXX")
  trap 'rm -rf "$work"' EXIT

  # 2. Đăng nhập ECR (cấu hình đăng nhập chỉ ở thư mục tạm) rồi kéo đúng digest.
  registry=${image%%/*}
  # shellcheck disable=SC2086
  ecr_token=$(aws ecr get-login-password --region "$(region_of "$image")" $AWS_TIMEOUTS 2>/dev/null) || ecr_token=''
  [ -n "$ecr_token" ] || fail 'không lấy được mã đăng nhập ECR'
  mkdir "$work/docker"
  printf '%s' "$ecr_token" | DOCKER_CONFIG=$work/docker docker login --username AWS --password-stdin "$registry" >/dev/null ||
    fail 'đăng nhập ECR lỗi'
  ecr_token=''
  DOCKER_CONFIG=$work/docker docker pull "$image" || fail 'docker pull lỗi'

  # 3. Kiểm cấu hình của bản và đọc giá trị trong chính image mới.
  docker_run --network none -v "$config_file:/etc/mail-alias/config.yaml:ro" --entrypoint node "$image" \
    dist/common/config/config-check.js /etc/mail-alias/config.yaml >/dev/null || fail 'config-check lỗi trên tệp cấu hình của bản'
  # SPEC-4/R-04: giá trị đọc bằng loadConfig (schema zod), rồi kiểm lại dạng chuỗi ở đây (fail-closed).
  read_js='const c=require("./dist/common/config/config.loader").loadConfig("/etc/mail-alias/config.yaml");process.stdout.write(c.web.origin+"\n"+c.http.body_limit_bytes+"\n")'
  settings=$(docker_run --network none -v "$config_file:/etc/mail-alias/config.yaml:ro" --entrypoint node "$image" -e "$read_js") ||
    fail 'không đọc được web.origin và http.body_limit_bytes từ tệp cấu hình'
  [ "$(printf '%s\n' "$settings" | wc -l)" -eq 2 ] || fail 'đầu ra đọc cấu hình không đúng hai dòng'
  api_url=$(printf '%s\n' "$settings" | sed -n 1p)
  max_body=$(printf '%s\n' "$settings" | sed -n 2p)
  matches "$api_url" '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?$' || fail 'web.origin phải là https://<host> viết thường, không cổng, không đường dẫn'
  case $api_url in *..*) fail 'web.origin có nhãn rỗng' ;; esac
  matches "$max_body" '^[1-9][0-9]{0,15}$' || fail 'http.body_limit_bytes không hợp lệ'
  site_address=${api_url#https://}
  docker_run --network none --tmpfs /srv/web:rw,mode=1777 -e WEB_SOURCE_DIR=/opt/web -e WEB_TARGET_DIR=/srv/web \
    -e "API_URL=$api_url" -e "SUPPORT_CONTACT_EMAIL=$support" --entrypoint /usr/local/bin/web-static-entrypoint.sh "$image" >/dev/null ||
    fail 'web-static từ chối API_URL hoặc SUPPORT_CONTACT_EMAIL'

  # 4. Bí mật.
  fetch_database_url "$env" "$image"

  # 5. Migration trước khi chuyển container. Đầu ra bỏ đi: lỗi kết nối có thể kèm chi tiết chuỗi kết nối.
  if ! (export DATABASE_URL; docker_run -e DATABASE_URL --entrypoint node "$image" dist/db/migrate-cli.js >/dev/null 2>&1); then
    fail 'migration lỗi (chi tiết không in để không lộ chuỗi kết nối)'
  fi

  # 6. Chép toàn bộ tệp của bản đè lên bản đang chạy.
  mkdir -p "$ROOT/infra" "$ROOT/state"
  cp -Rf "$bundle/infra/." "$ROOT/infra/" || fail 'chép cấu hình lỗi'
  chmod -R u=rwX,go=rX "$ROOT/infra" || fail 'đặt quyền cấu hình lỗi'

  # 7. Chuyển container.
  if ! (
    export APP_IMAGE=$image CONFIG_HOST_PATH=$ROOT/infra/config/$env.yaml AWSLOGS_REGION=$aws_region AWSLOGS_GROUP=$log_group
    export SITE_ADDRESS=$site_address MAX_BODY_BYTES=$max_body API_URL=$api_url SUPPORT_CONTACT_EMAIL=$support DATABASE_URL
    docker compose -p "$PROJECT" -f "$ROOT/infra/compose/docker-compose.yml" up -d
  ); then
    fail 'docker compose up lỗi'
  fi

  # 8. Ghi digest đang chạy.
  printf '%s\n' "$image" >"$ROOT/state/current-image.tmp" && mv -f "$ROOT/state/current-image.tmp" "$ROOT/state/current-image" ||
    fail 'không ghi được state/current-image'
  printf 'remote-deploy: đã triển khai %s lên %s\n' "$image" "$env"
}

do_ops() {
  [ $# -ge 2 ] || fail 'cách dùng: ops --env=<env> <release-state|live-check> [tham số]'
  case $1 in --env=*) env=${1#--env=} ;; *) fail 'thiếu --env' ;; esac
  shift
  check_env "$env"
  command=$1
  shift
  case $command in
    release-state) entry=dist/ops-cli/main.js ;;
    live-check) entry=dist/worker.js ;;
    *) fail 'lệnh ops không nằm trong danh sách cho phép (release-state, live-check)' ;;
  esac
  for arg in "$@"; do
    matches "$arg" "$ARG_RE" || fail 'tham số của lệnh có ký tự không được phép'
  done
  config_file=$ROOT/infra/config/$env.yaml
  [ -f "$config_file" ] || fail 'chưa có tệp cấu hình của env trên máy này'
  [ -f "$ROOT/state/current-image" ] || fail 'chưa có image đang chạy (state/current-image)'
  image=$(cat "$ROOT/state/current-image")
  check_image "$image"
  fetch_database_url "$env" "$image"
  export DATABASE_URL
  # exec: mã thoát của lệnh trong container là mã thoát của script.
  exec docker run --rm --cap-drop ALL --security-opt no-new-privileges:true -e DATABASE_URL \
    -e CONFIG_FILE=/etc/mail-alias/config.yaml -v "$config_file:/etc/mail-alias/config.yaml:ro" \
    --entrypoint node "$image" "$entry" "$command" "$@"
}

mode=${1:-}
[ $# -eq 0 ] || shift
case $mode in
  deploy) do_deploy "$@" ;;
  ops) do_ops "$@" ;;
  *) fail 'cách dùng: remote-deploy.sh <deploy|ops> ...' ;;
esac
