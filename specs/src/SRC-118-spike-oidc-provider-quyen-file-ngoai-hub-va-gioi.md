---
id: SRC-118
title: Spike: oidc-provider, quyền file ngoài hub và giới hạn OU cho DSN-4
version: 1.0.0
status: approved
owner: HoaNguyen
kind: spike-findings
received: 2026-11-29
from: Claude
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-29
approved_hash: sha256:cbd530365161876f57c82d4f
---
Spike cho DSN-4, 2026-11-29. Người làm: Claude. Môi trường: Node v24.21.0, oidc-provider 9.15.1 (npm, cài với --ignore-scripts), bộ nhớ thay adapter PostgreSQL. Mã thử nằm ngoài repo (thư mục scratchpad của phiên), không merge.

## Câu hỏi
(Q-B) oidc-provider có đáp ứng RZ-13, RZ-15, RZ-16, RZ-31 của DSN-4 không? (Q-C) hub có liệt kê và cấp quyền được trên file ngoài hub không, và scope drive.file có đủ không? (Q-E) giới hạn dung lượng OU có chặn tạo Doc và thư mục 0 byte không?

## Q-B: trả lời bằng mã nguồn và lần chạy thật
1. PKCE kiểm TRƯỚC khi tiêu mã. lib/actions/grants/authorization_code.js: dòng 41 `checkPKCE(...)`, dòng 58-63 so redirect_uri, dòng 69 `consumeGrantSource`. Chạy thật: verifier sai trả `{"status":400,"body":{"error":"invalid_grant","error_description":"grant request is invalid"}}`, sau đó verifier đúng với cùng mã trả 200. Vậy RISK-01 (thư viện tiêu mã trước PKCE) sai với 9.15.1; không cần grant tự viết cho điểm này.
2. Dùng lại mã thu hồi grant. lib/helpers/grant_source.js dòng 26-29: mã đã consumed thì `revoke(ctx, source.grantId)` rồi InvalidGrant. Chạy thật: dùng lại mã trả 400 invalid_grant; userinfo bằng access token đã cấp trước đó trả 401 sau lần dùng lại.
3. Tiêu mã nguyên tử phụ thuộc adapter. lib/models/authorization_code.js dòng 29-30: `consume()` gọi `adapter.consume(jti)` và bỏ qua giá trị trả về; thư viện chỉ biết "đã tiêu" qua cờ `consumed` đọc lúc `find` (grant_source.js dòng 10, 26). Hai request đồng thời cùng thấy chưa tiêu thì cả hai qua nếu `adapter.consume` không ném lỗi. (Suy luận từ mã: chưa chạy đua hai request thật; adapter ném lỗi InvalidGrant khi UPDATE ... WHERE consumed_at IS NULL trả 0 dòng là cách đã thấy khả thi trong mã.)
4. Hết hạn mã tính theo giây. lib/helpers/epoch_time.js: `Math.floor(date/1000)`; lib/models/base_model.js dòng 153: `isExpired` là `exp <= epochTime()`. TTL mã mặc định 60 giây (defaults.js dòng 353-355). Hạn 60 giây "tới mili giây" của SPEC-11/AC-77 không do thư viện bảo đảm.
5. Access token mặc định là chuỗi mờ. Chạy thật: `access_token` không phải JWT (không có ba đoạn), `expires_in = 3600` dù đặt `ttl.IdToken = 300` (defaults.js dòng 348-351: ttl.AccessToken mặc định 3600). Userinfo bằng access token trả 200; userinfo bằng id_token trả 401. Định dạng JWT cho access token chỉ có qua `resourceServer.accessTokenFormat` (lib/models/formats/index.js dòng 5, lib/helpers/configuration_result.js dòng 69-72), tức cần bật resourceIndicators.
6. Phiên của thư viện bỏ qua bộ xử lý interaction của app. Chạy thật (devInteractions tắt, interactions.url trỏ về bộ xử lý của app): lần authorize đầu gọi bộ xử lý 1 lần và nhận mã; lần authorize thứ hai với cùng cookie nhận mã mới mà bộ xử lý vẫn 1 lần gọi ("interaction handler calls: 1"). Vậy kiểm RZ-16 chỉ chạy lần đầu cho tới khi phiên của thư viện hết hạn (ttl.Session mặc định 14 ngày, defaults.js dòng 409-412).
7. devInteractions bật mặc định. defaults.js dòng 1148: `devInteractions: { enabled: true }`. Chạy thật với cấu hình mặc định: trang /interaction/<uid> trả 200 có form đăng nhập; với `features.devInteractions.enabled = false` trả 404.
8. Discovery và JWKS. Với `routes` đặt authorization `/oidc/authorize`, token `/oidc/token`, jwks `/oidc/jwks.json`, userinfo `/oidc/userinfo`, discovery trả đúng bốn URL đó; `id_token_signing_alg_values_supported` là `["RS256"]`; JWKS có các trường `kty, use, kid, alg, e, n`. Đường dẫn mặc định của thư viện là `/auth`, `/token`, `/jwks`, `/me` nên phải đặt `routes`. Cấu hình `jwks` nhận một lần lúc khởi tạo (defaults.js dòng 3086 `jwks: undefined`; lib/helpers/initialize_keystore.js kiểm kid trùng và use=sig); lib/helpers/keystore.js có lớp `ExternalSigningKey` (chưa thử). Chưa thấy cơ chế làm mới khóa không dựng lại Provider.
9. Lỗi authorize. redirect_uri lạ trả 400 không redirect (`status: 400, location: null`). PKCE method `plain` trả 303 về redirect_uri đã đăng ký kèm `error=invalid_request`. `prompt=none` khi chưa có phiên trả 303 về redirect_uri kèm `error=login_required`. Vậy "không lỗi nào thành chuyển hướng" (RZ-12) không đúng với các lỗi này nếu chỉ dựa vào thư viện; middleware phải chặn trước.
10. Code challenge bắt buộc: `pkce.required` trả true cho client thì authorize không có code_challenge bị từ chối (đo ở mục 9 với method sai; thiếu challenge chưa thử riêng).

## Q-C: chưa trả lời bằng thử nghiệm thật
Không có Google Workspace thật trong phiên spike. Bằng chứng có sẵn: chú thích trong mã app cũ lambda/docGrant.js dòng 22 ("permissions.list is 403 to a viewer, measured") và dòng 262 (Drive từ chối liệt kê quyền cho người dưới Editor), đo 2026-08-13 theo chính chú thích đó, dùng scope drive (lambda/gcpAuth.js). DSN-3/IC-08 chỉ xin drive.file cho CMP-04. Chưa kiểm: hub với drive.file có đọc được vai trò của alias trên file ngoài hub hay không. Cần lần chạy thật.

## Q-E: chưa trả lời bằng thử nghiệm thật
Không thử Admin console. SPEC-9/R-08 coi Doc, Sheet, thư mục là 0 byte khi tính hạn mức app; chưa có bằng chứng Google tính hay không tính chúng vào dung lượng OU, hay giới hạn OU có tồn tại trên Cloud Identity Free. Cần lần chạy thật.

## Câu hỏi còn mở
- Có chạy đua hai request đồng thời trên adapter PostgreSQL thật, xác nhận adapter ném InvalidGrant thì request thua không thu hồi grant của request thắng (mục 2 và 3).
- ExternalSigningKey và cách đổi khóa không khởi động lại (mục 8).
- Q-C và Q-E cần Workspace thật do owner hay Workspace admin chạy, theo các bước: (C) bằng hub đã ủy quyền với scope drive.file, gọi permissions.list trên file của người khác mà hub chỉ là reader và là editor; (E) đặt giới hạn dung lượng cho OU thử, rồi từ một danh tính trong OU thử tạo Doc và thư mục mới.
