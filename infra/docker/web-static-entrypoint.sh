#!/bin/sh
# Service web-static (DSN-1/CMP-16): chép web tĩnh từ image vào volume dùng chung với Caddy rồi sinh
# config.json từ cấu hình của môi trường (DSN-1/DM-43, DSN-1/RZ-13). Chạy một lần mỗi lần triển khai,
# chạy lại bao nhiêu lần cũng cho cùng kết quả.
#
# Biến môi trường (đều bắt buộc, không có mặc định):
#   WEB_SOURCE_DIR         thư mục build của web trong image (phải có index.html)
#   WEB_TARGET_DIR         thư mục volume dùng chung với Caddy: đường dẫn tuyệt đối, đã tồn tại
#   API_URL                địa chỉ API của chính môi trường = web.origin: origin trần http(s)://host[:cổng],
#                          không có dấu / cuối hay đường dẫn (Caddy phục vụ web và proxy /api cùng origin)
#   SUPPORT_CONTACT_EMAIL  địa chỉ liên hệ hỗ trợ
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

# URL: origin trần. Chỉ ký tự trong danh sách (xuống dòng, nháy, gạch chéo ngược, khoảng trắng, $, dấu huyền,
# ;, {, }, %, @, ?, # đều bị từ chối), http hoặc https, rồi host[:cổng] không có / hay đường dẫn.
case $API_URL in
  *[!A-Za-z0-9.:/-]*) fail 'API_URL có ký tự không được phép' ;;
esac
case $API_URL in
  http://?* | https://?*) ;;
  *) fail 'API_URL phải là origin trần dạng http(s)://host[:cổng]' ;;
esac
api_authority=${API_URL#*://}
case $api_authority in
  */* | .* | -* | :* | *: | *:*:*) fail 'API_URL phải là origin trần dạng http(s)://host[:cổng], không có đường dẫn' ;;
esac
case $api_authority in
  *:*)
    case ${api_authority##*:} in
      *[!0-9]*) fail 'API_URL có cổng không phải số' ;;
    esac
    ;;
esac

# Email: đúng một @, phần trước và phần sau không rỗng, phần tên miền có dấu chấm ở giữa.
case $SUPPORT_CONTACT_EMAIL in
  *[!A-Za-z0-9.@_%+-]*) fail 'SUPPORT_CONTACT_EMAIL có ký tự không được phép' ;;
esac
case $SUPPORT_CONTACT_EMAIL in
  *@*@*) fail 'SUPPORT_CONTACT_EMAIL phải có đúng một ký tự @' ;;
  @* | *@) fail 'SUPPORT_CONTACT_EMAIL thiếu phần trước hoặc phần sau @' ;;
  *@?*.?*) ;;
  *) fail 'SUPPORT_CONTACT_EMAIL phải có dạng tên@miền.đuôi' ;;
esac
case ${SUPPORT_CONTACT_EMAIL#*@} in
  .* | *.) fail 'SUPPORT_CONTACT_EMAIL có tên miền không hợp lệ' ;;
esac

# Đích: đường dẫn tuyệt đối, đã tồn tại, không phải gốc, không có `..`, không có dấu / cuối, không phải
# nguồn (bước dọn bên dưới xóa mọi thứ trong đích).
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

# Sinh config.json vào tệp tạm cạnh nguồn trước, để lỗi ghi không làm hỏng volume.
config_tmp=$(mktemp "$target_real/.config.json.XXXXXX")
trap 'rm -f "$config_tmp"' EXIT
printf '{"apiUrl":"%s","supportContactEmail":"%s"}\n' "$API_URL" "$SUPPORT_CONTACT_EMAIL" >"$config_tmp"
chmod 644 "$config_tmp"

# Bỏ bản web cũ (kể cả tệp mang hash của bản trước), chép bản mới, rồi đặt config.json bằng mv (nguyên tử
# trong cùng thư mục) sau cùng để nó luôn là bản sinh từ cấu hình, không phải tệp cùng tên trong bản build.
find "$target_real" -mindepth 1 -maxdepth 1 ! -name "${config_tmp##*/}" -exec rm -rf {} +
cp -R "$source_real"/. "$target_real"/
mv -f "$config_tmp" "$target_real/config.json"
printf 'web-static: đã chép web và sinh config.json\n'
