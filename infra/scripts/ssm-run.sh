#!/bin/sh
# Chạy MỘT lệnh trên EC2 của một môi trường qua SSM Run Command (DSN-1/DEC-09: không SSH, không key dài hạn), chờ kết quả
# và trả mã thoát của lệnh từ xa làm mã thoát của script. Dùng chung cho `remote-deploy`, `release-state`, `live-check`
# (SPEC-4/R-02, DSN-1/API-92, API-97, API-98, API-99). Workflow GitHub gọi script này bằng role OIDC của môi trường:
# quyền duy nhất cần là ssm:SendCommand (document AWS-RunShellScript + đúng instance của môi trường) và
# ssm:GetCommandInvocation (infra/aws/iam/github-oidc-role-policy.json).
#
#   ssm-run.sh --instance-id <i-...> --env <env> [--region <region>] [--timeout <giây>] [--poll <giây>]
#              [--bundle-file <gói.tgz>] -- <lệnh> [tham số...]
#
#   lệnh = release-state | live-check   chạy `remote-deploy.sh ops` (infra/scripts/remote-deploy.sh) của bản đang chạy
#                                       trên máy đích, trong image đang chạy; tham số là của lệnh đó
#   lệnh = remote-deploy                triển khai một bản: --bundle-file là tar.gz của thư mục infra/ ở ĐÚNG commit
#                                       của bản (tar -czf gói.tgz infra), được gửi trong chính lệnh (base64), giải vào
#                                       thư mục tạm trên máy đích rồi chạy remote-deploy.sh của chính bản đó; tham số
#                                       (--image=..., --aws-region=..., --log-group=..., --support-contact=...) do
#                                       remote-deploy.sh kiểm chặt
#
# Instance: truyền --instance-id (IAM mẫu giới hạn ssm:SendCommand theo ARN instance của môi trường, không theo tag, và
# role OIDC không có ec2:DescribeInstances nên không tra theo tag được).
#
# Mã thoát (pipeline cần phân biệt 0, 1, 2 của release-state và live-check):
#   0, 1, 2, ... mã thoát của lệnh từ xa (chỉ khi lệnh chạy xong: trạng thái Success mã 0, hoặc Failed mã 1 đến 255)
#   64  dùng sai script này (tham số, lệnh ngoài danh sách cho phép, ký tự không được phép): chưa gọi aws
#   70  lỗi vận chuyển: send-command lỗi, hết thời hạn, lệnh bị hủy hay hết giờ bên SSM, đọc kết quả lỗi
# Giới hạn đã biết: GetCommandInvocation chỉ trả tối đa 24000 ký tự mỗi luồng; gói --bundle-file tối đa 90000 ký tự
# base64 (giới hạn 100 KB của một yêu cầu send-command).
#
# Bảo mật: tên lệnh theo danh sách cho phép; mỗi tham số chỉ gồm ký tự [A-Za-z0-9_@+=:,./-] (không nháy, `;`, `$`, dấu
# huyền, khoảng trắng, xuống dòng, gạch chéo ngược) và còn được bọc nháy đơn khi ghép lệnh từ xa, nên không chèn được
# lệnh. Không bí mật nào đi qua script này (bí mật do EC2 tự lấy từ SSM); không `set -x`.
set -eu
LC_ALL=C
export LC_ALL

REMOTE_ROOT=/opt/mail-alias
ARG_RE='^[A-Za-z0-9_@+=:,./-]{1,200}$'
MAX_BUNDLE_B64=90000
AWS_TIMEOUTS='--cli-connect-timeout 10 --cli-read-timeout 30'

usage_fail() {
  printf 'ssm-run: %s\n' "$1" >&2
  exit 64
}

transport_fail() {
  printf 'ssm-run: %s\n' "$1" >&2
  exit 70
}

matches() {
  case $1 in
    *'
'*) return 1 ;;
  esac
  printf '%s\n' "$1" | grep -Eq "$2"
}

instance='' env='' region='' timeout=900 poll=5 bundle_file=''
while [ $# -gt 0 ]; do
  case $1 in
    --instance-id | --env | --region | --timeout | --poll | --bundle-file)
      [ $# -ge 2 ] || usage_fail "thiếu giá trị của $1"
      case $1 in
        --instance-id) instance=$2 ;;
        --env) env=$2 ;;
        --region) region=$2 ;;
        --timeout) timeout=$2 ;;
        --poll) poll=$2 ;;
        --bundle-file) bundle_file=$2 ;;
      esac
      shift 2
      ;;
    --)
      shift
      break
      ;;
    *) usage_fail 'tùy chọn không được biết' ;;
  esac
done

matches "$instance" '^i-[0-9a-f]{8,17}$' || usage_fail '--instance-id phải có dạng i-<hex>'
matches "$env" '^[a-z][a-z0-9-]{0,31}$' || usage_fail '--env không hợp lệ'
[ -z "$region" ] || matches "$region" '^[a-z]{2}(-[a-z]+)+-[0-9]$' || usage_fail '--region không hợp lệ'
matches "$timeout" '^[0-9]{1,4}$' && [ "$timeout" -ge 30 ] && [ "$timeout" -le 3600 ] || usage_fail '--timeout phải từ 30 đến 3600 giây'
matches "$poll" '^[0-9]{1,2}$' && [ "$poll" -ge 1 ] && [ "$poll" -le 60 ] || usage_fail '--poll phải từ 1 đến 60 giây'

[ $# -ge 1 ] || usage_fail 'thiếu lệnh sau --'
command=$1
shift
case $command in
  release-state | live-check | remote-deploy) ;;
  *) usage_fail 'lệnh không nằm trong danh sách cho phép (release-state, live-check, remote-deploy)' ;;
esac
for arg in "$@"; do
  matches "$arg" "$ARG_RE" || usage_fail 'tham số có ký tự không được phép hoặc rỗng'
done

quoted_args=''
for arg in "$@"; do
  quoted_args="$quoted_args '$arg'"
done

if [ "$command" = remote-deploy ]; then
  [ -n "$bundle_file" ] && [ -f "$bundle_file" ] && [ -r "$bundle_file" ] || usage_fail 'remote-deploy cần --bundle-file là tệp tar.gz đọc được'
  bundle_b64=$(base64 <"$bundle_file" | tr -d '\n')
  [ -n "$bundle_b64" ] && [ "${#bundle_b64}" -le "$MAX_BUNDLE_B64" ] || usage_fail "gói cấu hình quá lớn (tối đa $MAX_BUNDLE_B64 ký tự base64)"
  matches "$bundle_b64" '^[A-Za-z0-9+/=]+$' || usage_fail 'gói cấu hình không mã hóa được'
  # Giải gói vào thư mục tạm của máy đích (đọc được bởi mọi người để container đọc cấu hình), chạy script của chính bản.
  script="set -eu; t=\$(mktemp -d \${TMPDIR:-/tmp}/mail-alias-deploy.XXXXXX); trap 'rm -rf \$t' EXIT; chmod 755 \$t; printf %s '$bundle_b64' | base64 -d | tar -xzf - -C \$t; sh \$t/infra/scripts/remote-deploy.sh deploy '--env=$env' --bundle=\$t$quoted_args"
else
  [ -z "$bundle_file" ] || usage_fail '--bundle-file chỉ dùng với remote-deploy'
  script="sh $REMOTE_ROOT/infra/scripts/remote-deploy.sh ops '--env=$env' '$command'$quoted_args"
fi
# Chuỗi JSON dựng bằng printf: không cho nháy kép hay gạch chéo ngược lọt vào.
case $script in
  *'"'* | *\\*) usage_fail 'lệnh từ xa có ký tự không thể mã hóa JSON' ;;
esac
parameters=$(printf '{"commands":["%s"],"executionTimeout":["%s"]}' "$script" "$timeout")

# aws có thể cần --region; mọi lệnh đều có timeout kết nối và đọc.
awsx() {
  if [ -n "$region" ]; then
    # shellcheck disable=SC2086
    aws "$@" --region "$region" $AWS_TIMEOUTS
  else
    # shellcheck disable=SC2086
    aws "$@" $AWS_TIMEOUTS
  fi
}

errors=$(mktemp "${TMPDIR:-/tmp}/ssm-run.XXXXXX")
trap 'rm -f "$errors"' EXIT

command_id=$(awsx ssm send-command --document-name AWS-RunShellScript --instance-ids "$instance" \
  --parameters "$parameters" --timeout-seconds 60 --query Command.CommandId --output text 2>"$errors") || {
  head -c 300 "$errors" >&2
  transport_fail 'send-command lỗi'
}
matches "$command_id" '^[A-Za-z0-9-]{1,64}$' || transport_fail 'send-command không trả mã lệnh hợp lệ'

invocation() {
  awsx ssm get-command-invocation --command-id "$command_id" --instance-id "$instance" --query "$1" --output text 2>/dev/null
}

# Vòng thăm dò có giới hạn: tối đa timeout/poll lần, mỗi lần chờ poll giây.
attempts=$((timeout / poll))
i=0
status=''
while [ "$i" -lt "$attempts" ]; do
  i=$((i + 1))
  sleep "$poll"
  status=$(invocation Status) || status=''
  case $status in
    Success | Failed | Cancelled | Cancelling | TimedOut) break ;;
  esac
  status=''
done
[ -n "$status" ] || transport_fail 'hết thời hạn chờ lệnh từ xa'

response_code=$(invocation ResponseCode) || transport_fail 'không đọc được mã thoát của lệnh từ xa'
remote_out=$(invocation StandardOutputContent) || transport_fail 'không đọc được stdout của lệnh từ xa'
remote_err=$(invocation StandardErrorContent) || transport_fail 'không đọc được stderr của lệnh từ xa'
[ -z "$remote_out" ] || printf '%s\n' "$remote_out"
[ -z "$remote_err" ] || printf '%s\n' "$remote_err" >&2

case $status in
  Success)
    [ "$response_code" = 0 ] || transport_fail 'trạng thái Success nhưng mã thoát không phải 0'
    exit 0
    ;;
  Failed)
    matches "$response_code" '^[0-9]{1,3}$' && [ "$response_code" -ge 1 ] && [ "$response_code" -le 255 ] ||
      transport_fail 'lệnh từ xa lỗi nhưng không có mã thoát hợp lệ'
    exit "$response_code"
    ;;
  *) transport_fail "lệnh từ xa kết thúc với trạng thái $status" ;;
esac
