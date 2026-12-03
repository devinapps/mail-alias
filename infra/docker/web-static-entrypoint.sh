#!/bin/sh
# Service web-static (DSN-1/CMP-16): chép web tĩnh từ image vào volume dùng chung với Caddy rồi sinh
# config.json từ cấu hình của môi trường (DSN-1/DM-43, DSN-1/RZ-13). Chạy một lần mỗi lần triển khai,
# chạy lại bao nhiêu lần cũng cho cùng kết quả.
#
# Biến môi trường (đều bắt buộc, không có mặc định):
#   WEB_SOURCE_DIR         thư mục build của web trong image (phải có index.html)
#   WEB_TARGET_DIR         thư mục volume dùng chung với Caddy: đường dẫn tuyệt đối, đã tồn tại
#   API_URL                địa chỉ API của chính môi trường = web.origin của tệp cấu hình, đúng dạng chuẩn hóa
#                          (new URL(v).origin === v): http(s)://host[:cổng] viết thường, không có cổng mặc định,
#                          không có dấu / cuối hay đường dẫn. live-check so chuỗi này với web.origin nên kiểm
#                          ở đây không được lỏng hơn schema của web.origin (config.schema.ts)
#   SUPPORT_CONTACT_EMAIL  địa chỉ liên hệ hỗ trợ
#
# Biến tùy chọn:
#   COMPANY_TIMEZONE       múi giờ IANA của công ty, thành khóa companyTimezone của config.json (web tính "N phút
#                          trước" và ngày theo múi giờ này, SPEC-3/R-07, DSN-1/RZ-51); không đặt hoặc rỗng thì
#                          Asia/Ho_Chi_Minh (GMT+7, quyết định của owner)
#
# Giá trị đi vào JSON chỉ qua danh sách ký tự cho phép, nên không có dấu nháy, gạch chéo ngược, ký tự
# điều khiển hay ký hiệu của shell nào lọt tới tệp. Không có `eval`; thông báo lỗi chỉ nêu tên biến, không
# nêu giá trị.
set -eu
LC_ALL=C
export LC_ALL

fail() {
  printf 'web-static: %s\n' "$1" >&2
  exit 1
}

: "${WEB_SOURCE_DIR:?WEB_SOURCE_DIR chưa đặt}"
: "${WEB_TARGET_DIR:?WEB_TARGET_DIR chưa đặt}"
: "${API_URL:?API_URL chưa đặt}"
: "${SUPPORT_CONTACT_EMAIL:?SUPPORT_CONTACT_EMAIL chưa đặt}"

# Kiểm hết đầu vào trước khi đụng vào volume: lỗi thì bản web đang phục vụ còn nguyên.

# URL: lớp đầu chỉ cho ký tự viết thường của origin (nháy, gạch chéo ngược, khoảng trắng, xuống dòng, $, dấu huyền,
# ;, {, }, %, @, ?, #, chữ hoa đều bị từ chối); lớp sau là nguồn quyết định: chính `new URL` của Node (Node có sẵn trong
# image) phải trả origin bằng đúng chuỗi, nên chữ hoa, cổng mặc định (:80 với http, :443 với https), cổng có số 0 đầu,
# cổng quá 65535 hay rỗng, host rỗng, dạng IPv4 rút gọn, đường dẫn và dấu / cuối đều bị từ chối như schema web.origin.
case $API_URL in
  *[!a-z0-9.:/-]*) fail 'API_URL có ký tự không được phép' ;;
esac
case ${API_URL#*://} in
  *..* | .* | -* | :*) fail 'API_URL có host rỗng hoặc nhãn rỗng' ;;
esac
export API_URL
node -e 'const v = process.env.API_URL; try { const u = new URL(v); process.exit((u.protocol === "http:" || u.protocol === "https:") && u.origin === v ? 0 : 1); } catch { process.exit(1); }' ||
  fail 'API_URL phải là origin trần chuẩn hóa dạng http(s)://host[:cổng] (khớp new URL(v).origin), không cổng mặc định, không đường dẫn'

# Múi giờ: lớp đầu chỉ cho ký tự của tên IANA; lớp sau là nguồn quyết định: `Intl` của Node phải nhận ra tên đó.
COMPANY_TIMEZONE=${COMPANY_TIMEZONE:-Asia/Ho_Chi_Minh}
case $COMPANY_TIMEZONE in
  *[!A-Za-z0-9_/+-]*) fail 'COMPANY_TIMEZONE có ký tự không được phép' ;;
esac
export COMPANY_TIMEZONE
node -e 'try { new Intl.DateTimeFormat("en-GB", { timeZone: process.env.COMPANY_TIMEZONE }); } catch { process.exit(1); }' ||
  fail 'COMPANY_TIMEZONE không phải múi giờ IANA hợp lệ'

# Email: đúng một @, phần trước và phần sau không rỗng; tên miền chỉ chữ, số, dấu chấm, gạch ngang, có dấu chấm ở giữa.
case $SUPPORT_CONTACT_EMAIL in
  *[!A-Za-z0-9.@_+-]*) fail 'SUPPORT_CONTACT_EMAIL có ký tự không được phép' ;;
esac
case $SUPPORT_CONTACT_EMAIL in
  *@*@*) fail 'SUPPORT_CONTACT_EMAIL phải có đúng một ký tự @' ;;
  @* | *@) fail 'SUPPORT_CONTACT_EMAIL thiếu phần trước hoặc phần sau @' ;;
  *@?*.?*) ;;
  *) fail 'SUPPORT_CONTACT_EMAIL phải có dạng tên@miền.đuôi' ;;
esac
case ${SUPPORT_CONTACT_EMAIL#*@} in
  .* | *. | *[!A-Za-z0-9.-]*) fail 'SUPPORT_CONTACT_EMAIL có tên miền không hợp lệ' ;;
esac

# Đích: đường dẫn tuyệt đối, đã tồn tại, không phải gốc, không có `..`, không có dấu / cuối, không phải
# nguồn (bước dọn bên dưới xóa mọi mục trong đích không còn trong nguồn).
case $WEB_TARGET_DIR in
  /) fail 'WEB_TARGET_DIR không được là /' ;;
  /*) ;;
  *) fail 'WEB_TARGET_DIR phải là đường dẫn tuyệt đối' ;;
esac
case $WEB_TARGET_DIR in
  */ | */.. | */../* | *[!A-Za-z0-9._/@+~-]*) fail 'WEB_TARGET_DIR có đường dẫn không hợp lệ' ;;
esac
[ -d "$WEB_TARGET_DIR" ] || fail 'WEB_TARGET_DIR không phải thư mục đã tồn tại'
[ -d "$WEB_SOURCE_DIR" ] || fail 'WEB_SOURCE_DIR không phải thư mục'
[ -f "$WEB_SOURCE_DIR/index.html" ] || fail 'WEB_SOURCE_DIR không có index.html (bản build web lỗi hoặc thiếu)'
source_real=$(cd "$WEB_SOURCE_DIR" && pwd -P)
target_real=$(cd "$WEB_TARGET_DIR" && pwd -P)
[ "$source_real" != "$target_real" ] || fail 'WEB_TARGET_DIR trùng WEB_SOURCE_DIR'
[ "$target_real" != / ] || fail 'WEB_TARGET_DIR không được là /'

# Thứ tự chép (mục tiêu: lỗi giữa chừng thì bản web đang phục vụ còn nguyên, và /config.json không bao giờ rơi về
# index.html của SPA):
#   1. ghi config.json mới vào tệp tạm cùng thư mục; nếu volume chưa có config.json thì đặt luôn bản này (lần chạy
#      đầu), để các bước sau không có lúc nào thiếu config.json;
#   2. chép đè mọi thứ trừ index.html và config.json của bản build (config.json của bản build không bao giờ được
#      phục vụ, kể cả thoáng qua);
#   3. chép index.html sau cùng: cp lỗi ở bước 2 thì index.html cũ vẫn trỏ tới các tệp cũ, chưa bị bỏ;
#   4. xóa mọi mục trong đích không còn trong nguồn, ở mọi cấp (tệp mang hash của bản trước), trừ config.json
#      (giữ bản cũ cho tới khi mv thay) và tệp tạm; xóa sau cùng để cp lỗi không làm mất tệp cũ;
#   5. mv config.json mới đè lên cũ (nguyên tử trong cùng thư mục).
config_tmp=$(mktemp "$target_real/.config.json.XXXXXX")
trap 'rm -f "$config_tmp" "$config_tmp.first"' EXIT
printf '{"apiUrl":"%s","supportContactEmail":"%s","companyTimezone":"%s"}\n' "$API_URL" "$SUPPORT_CONTACT_EMAIL" "$COMPANY_TIMEZONE" >"$config_tmp"
chmod 644 "$config_tmp"
if [ ! -e "$target_real/config.json" ]; then
  cp "$config_tmp" "$config_tmp.first"
  mv -f "$config_tmp.first" "$target_real/config.json"
fi

# GNU cp -R tạo thư mục đích với quyền của nguồn ngay khi bắt đầu chép; nguồn không đọc được thì cp dừng và để lại
# thư mục rỗng mà chủ không ghi, không đọc được, lần chạy sau không chép vào hay xóa được nữa. Trả lại quyền rwx cho
# chủ trên mọi thư mục như vậy của đích trước khi chép để chạy lại vẫn đúng; `\;` (không phải `+`) để chmod chạy
# trước khi find đi vào thư mục đó.
find "$target_real" -mindepth 1 -type d ! -perm -u=rwx -exec chmod u+rwx {} \;

for entry in "$source_real"/* "$source_real"/.[!.]* "$source_real"/..?*; do
  [ -e "$entry" ] || [ -L "$entry" ] || continue
  case ${entry##*/} in
    index.html | config.json) continue ;;
  esac
  cp -R "$entry" "$target_real"/
done
cp "$source_real/index.html" "$target_real/index.html"

SOURCE_REAL=$source_real TARGET_REAL=$target_real find "$target_real" -mindepth 1 -depth \
  ! -path "$target_real/config.json" ! -path "$target_real/.config.json.*" \
  -exec sh -c 'for path; do
    relative=${path#"$TARGET_REAL"/}
    [ -e "$SOURCE_REAL/$relative" ] || [ -L "$SOURCE_REAL/$relative" ] || rm -rf "$path"
  done' sh {} +

mv -f "$config_tmp" "$target_real/config.json"
printf 'web-static: đã chép web và sinh config.json\n'
