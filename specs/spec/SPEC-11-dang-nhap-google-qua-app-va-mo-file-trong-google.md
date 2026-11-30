---
id: SPEC-11
title: Đăng nhập Google qua app và mở file trong Google
version: 3.0.1
status: approved
owner: HoaNguyen
flow: project
depth: full
risk: high
review:
parent: [BRIEF-1@1.1.0]
supersedes:
approved_by: HoaNguyen
approved_at: 2026-11-30
approved_hash: sha256:3d05e4546281984e5a198e61
---

# SPEC-11: Đăng nhập Google qua app và mở file trong Google

<!-- Skyline SPEC (project flow, full). One row, one fact. Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). Each unknown becomes a CLARIFY marker; never guess. -->

## 1. Scope

Hiện thực BRIEF-1/C-69, BRIEF-1/C-70, BRIEF-1/C-71, BRIEF-1/C-72, BRIEF-1/C-73, BRIEF-1/C-74 và BRIEF-1/C-75: app là nhà cung cấp đăng nhập OpenID Connect cho danh tính của alias (SPEC-10/T-01) để alias mở file trong trình soạn của Google, thay cho app cũ khi chuyển hệ thống và giữ tên miền alias-mail.inapps.net (SRC-108#L21, SRC-108#L34, SRC-109#L19).

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Nhà cung cấp đăng nhập | Phần của app mà Google tin để xác nhận danh tính của alias qua OpenID Connect | SRC-1#L87, SRC-1#L240 |
| T-02 | Ticket mở | Bản ghi dùng một lần, sống ngắn, chuyển phiên app sang luồng chuyển hướng của Google, gắn alias, file và đích lúc cấp | SRC-1#L305 |
| T-03 | Phiên SSO | Phiên trình duyệt ngắn hạn, riêng cho các endpoint SSO, tạo khi đổi ticket mở, mang trong một cookie riêng | SRC-1#L305, SRC-1#L306 |
| T-04 | Mã ủy quyền | Mã dùng một lần app cấp cho Google sau bước authorize, đổi lấy ID token | SRC-1#L298 |
| T-05 | Khóa ký | Khóa riêng app dùng để ký ID token; nửa công khai được công bố trong JWKS | SRC-1#L91, SRC-1#L310, SRC-1#L311 |
| T-06 | Hồ sơ SSO | Cài đặt trong Google Admin cho Google tin app khi đăng nhập, gán cho một OU | SRC-1#L301 |
| T-07 | Không đủ điều kiện | Câu từ chối khi phiên không phải của alias có danh tính đã ghi nhận; không ký gì | SRC-1#L302 |
| T-08 | Đích | Địa chỉ trình soạn hay trình xem của Google mà file mở tới, đã kiểm hợp lệ trước khi chuyển hướng | SRC-1#L241, SRC-1#L242 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | OpenTicket.alias | ref | có | cố định lúc cấp; R-08 | SRC-1#L305 |
| DF-02 | OpenTicket.file | ref | có | cố định lúc cấp; R-08 | SRC-1#L305 |
| DF-03 | OpenTicket.destination | text | có | cố định lúc cấp; đã qua R-15 | SRC-1#L305, SRC-1#L241 |
| DF-04 | OpenTicket.issuedAt | timestamp | có | R-08 | SRC-1#L305 |
| DF-05 | SsoSession.alias | ref | có | lấy từ ticket đã đổi; R-08 | SRC-1#L305 |
| DF-06 | SsoSession.issuedAt | timestamp | có | R-09 | SRC-1#L306 |
| DF-13 | SsoSession.file | ref | có | lấy từ ticket đã đổi, để bản ghi audit của authorize nêu file; R-22 | SRC-1#L305, SRC-1#L312 |
| DF-07 | AuthorizationCode.subject | text | có | địa chỉ danh tính lấy từ phiên SSO; R-06 | SRC-1#L302 |
| DF-08 | AuthorizationCode.issuedAt | timestamp | có | R-03 | SRC-1#L298 |
| DF-09 | AuthorizationCode.pkceChallenge | text | có | phương thức S256; R-02 | SRC-1#L297 |
| DF-10 | AuthorizationCode.nonce | text | không | chỉ có khi Google gửi; R-04 | SRC-1#L299 |
| DF-11 | OpenAcknowledgement.alias | ref | có | cùng DF-12 là duy nhất; R-18 | SRC-1#L245 |
| DF-12 | OpenAcknowledgement.file | ref | có | R-18 | SRC-1#L245 |

## 4. States

| Code | Machine | State | Kind |
| --- | --- | --- | --- |
| S-01 | Ticket mở | còn hiệu lực | initial |
| S-02 | Ticket mở | đã đổi | terminal |
| S-03 | Ticket mở | hết hạn hoặc bị hủy | terminal |
| S-04 | Mã ủy quyền | còn hiệu lực | initial |
| S-05 | Mã ủy quyền | đã đổi | terminal |
| S-06 | Mã ủy quyền | hết hạn hoặc bị hủy | terminal |
| S-07 | Phiên SSO | còn hiệu lực | initial |
| S-08 | Phiên SSO | hết hạn hoặc bị hủy | terminal |

| Code | From | Event | Guard | To | Rules |
| --- | --- | --- | --- | --- | --- |
| X-01 | S-01 | đổi ticket | age_seconds <= 60 | S-02 | R-08, R-10 |
| X-02 | S-01 | đổi ticket | age_seconds > 60 | S-03 | R-08 |
| X-03 | S-01 | sự kiện kết thúc phiên của alias (R-12) | | S-03 | R-12 |
| X-04 | S-04 | đổi mã lấy token | client_ok and grant_ok and verifier_ok and age_seconds <= 60 | S-05 | R-03, R-10 |
| X-05 | S-04 | đổi mã lấy token | not client_ok | S-04 | R-03 |
| X-06 | S-04 | đổi mã lấy token | client_ok and grant_ok and not verifier_ok and age_seconds <= 60 | S-04 | R-03 |
| X-07 | S-04 | đổi mã lấy token | client_ok and grant_ok and age_seconds > 60 | S-06 | R-03 |
| X-12 | S-04 | đổi mã lấy token | client_ok and not grant_ok | S-04 | R-03 |
| X-08 | S-04 | sự kiện kết thúc phiên của alias (R-12) | | S-06 | R-12 |
| X-09 | S-07 | Google gọi authorize | age_seconds <= 300 | S-07 | R-02, R-06, R-09 |
| X-10 | S-07 | Google gọi authorize | age_seconds > 300 | S-08 | R-09 |
| X-11 | S-07 | sự kiện kết thúc phiên của alias (R-12) | | S-08 | R-12 |

`age_seconds` là thời gian từ lúc cấp bản ghi tới lúc nhận request, tính chính xác tới mili giây, không làm tròn: 60,000 giây còn nhận, 60,001 giây đã quá (SRC-112#L29, SRC-112#L43). `client_ok` là client xác thực đúng theo R-03; `grant_ok` là grant = authorization_code; `verifier_ok` là PKCE verifier khớp challenge (SRC-1#L298). Thứ tự kiểm theo bảng R-03: client, grant, mã, tuổi, verifier.

Ô bị từ chối:

- S-02 × đổi ticket, S-03 × đổi ticket: từ chối với cùng lỗi "ticket không hợp lệ" như ticket không tồn tại, không tạo phiên SSO (R-08, AC-31, AC-33).
- S-05 × đổi mã lấy token, S-06 × đổi mã lấy token: từ chối invalid_grant, cùng câu chữ với mã không tồn tại (R-03, AC-12, AC-15).
- S-08 × Google gọi authorize: từ chối bằng trang lỗi, không chuyển hướng, không cấp mã (R-02, R-09, AC-39).
- S-02, S-03, S-05, S-06, S-08 không sửa, không mở lại được; bản ghi chỉ còn giá trị cho audit (R-10, R-22).

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | App công bố không cần xác thực một tài liệu discovery OpenID Connect nêu issuer, các endpoint authorization, token, userinfo và JWKS, luồng authorization code, ký RS256, scope openid, email và profile, xác thực client bằng client_secret_basic và client_secret_post, và PKCE S256; khi issuer hay thông tin client SSO chưa cấu hình thì trả lỗi dịch vụ không sẵn sàng "chưa cấu hình" thay vì tài liệu thiếu; mỗi lần lấy được ghi audit | SRC-1#L240 |
| R-02 | Yêu cầu authorize chỉ được nhận khi redirect URI đúng bằng callback Google đã đăng ký, client id là client đã cấu hình, response type là code, scope chứa openid và có PKCE challenge S256; mọi lần từ chối hiện thành trang lỗi, không bao giờ thành chuyển hướng | SRC-1#L297 |
| R-03 | Token chỉ cấp cho client xác thực bằng client_secret_basic hoặc client_secret_post, so sánh hằng thời gian và giá trị rỗng không bao giờ khớp, chỉ cho grant authorization_code, chỉ cho mã cấp không quá 60 giây trước, và chỉ sau khi kiểm PKCE verifier trước khi tiêu mã; client sai hay rỗng nhận invalid_client, grant khác bị từ chối, mã không tồn tại, đã dùng hay hết hạn nhận invalid_grant với cùng câu chữ cho không tồn tại và đã dùng, dùng lại mã đã đổi trong 60 giây đầu với client và verifier đúng thì access token đã cấp từ mã đó bị hủy (request thua trong một cuộc đua hai request đồng thời không tính là dùng lại), verifier sai nhận invalid_grant, không giới hạn số lần thử vì mã chỉ sống 60 giây, và mã vẫn đổi được bằng verifier đúng; mọi phản hồi token đánh dấu không được cache | SRC-1#L298, SRC-112#L30, SRC-112#L43, SRC-121#L19, SRC-121#L22 |
| R-04 | ID token là JWT ký RS256 mang kid của khóa ký, issuer của app, audience chỉ là client id SSO, địa chỉ danh tính làm cả subject lẫn email, email_verified true, nonce của Google chỉ khi Google gửi, thời hạn cố định tối đa 300 giây; không bên gọi nào chọn được thuật toán hay thời hạn | SRC-1#L299 |
| R-05 | Userinfo chỉ trả lời cho bearer token là access token mờ chính app cấp ở bước đổi mã, do app tra cứu (token không mang thuật toán nào để bên gọi chọn), kiểm hạn, issuer và audience, hạn của access token là 300 giây kể từ lúc cấp, hết hiệu lực tại đúng giây 300, và `expires_in` trong phản hồi token là 300, trả subject, email và email_verified trong phản hồi không được cache; ID token dùng làm bearer, token chưa từng cấp và mọi request khác nhận HTTP 401 invalid_token | SRC-1#L300, SRC-119#L21, SRC-120#L21, SRC-121#L18, SRC-121#L22, SRC-118#L25 |
| R-06 | App chỉ xác nhận danh tính đã cấp của chính alias đang đăng nhập: subject chỉ lấy từ phiên SSO (T-03) của alias, không bao giờ từ login_hint hay trường nào khác của yêu cầu; request authorize không có phiên SSO, phiên SSO không gắn alias nào (ví dụ gắn địa chỉ hub), hay phiên của alias chưa có danh tính ghi nhận bị từ chối "không đủ điều kiện" và không ký gì; hub thêm sau khi triển khai bị từ chối như vậy mà không đổi mã; phiên app của admin gọi chức năng SSO bị từ chối với thông báo login admin không có hộp thư (SPEC-1/R-16) | SRC-1#L88, SRC-1#L302 |
| R-07 | Google chỉ tin app qua một hồ sơ SSO gán cho OU danh tính (SPEC-10/T-03), không bao giờ cho gốc hay OU chứa tài khoản nhân viên; Workspace admin kiểm lại việc gán sau mỗi thay đổi cài đặt SSO hay OU trong Google Admin: tài khoản nhân viên vẫn đăng nhập Google bằng mật khẩu riêng và vẫn nhận mail | SRC-1#L301 |
| R-08 | Phiên app sang luồng Google qua một ticket mở chỉ cấp cho alias đã xác thực, không phải admin, hiệu lực tối đa 60 giây, cố định alias, file và đích lúc cấp; ticket không gắn với phiên app hay trình duyệt đã xin nó, rủi ro lộ URL ticket được giới hạn bằng hạn 60 giây và dùng một lần (R-10); ticket không tồn tại, đã dùng hay hết hạn nhận cùng lỗi "ticket không hợp lệ"; đổi ticket tạo một phiên SSO riêng có giá trị không bằng và không chứa token phiên app; request đổi ticket không đổi được đích | SRC-1#L305, SRC-112#L31, SRC-112#L43 |
| R-09 | Phiên SSO nằm trong cookie HttpOnly, Secure, SameSite=Lax, host-only, hết hạn trong 300 giây, path giới hạn ở các endpoint SSO đúng như trình duyệt thấy; cookie chỉ được đọc theo đúng tên: cookie có tên chỉ chứa tên đó bị bỏ qua, có cookie trùng tên thì chỉ dùng cái đầu tiên | SRC-1#L306 |
| R-10 | Mỗi ticket mở và mỗi mã ủy quyền chỉ đổi được đúng một lần, nguyên tử: hai yêu cầu đồng thời không bao giờ cùng đổi được, và mọi lần sau đều bị từ chối | SRC-1#L307 |
| R-11 | Ticket mở, giá trị phiên SSO, mã ủy quyền và access token không bao giờ được nhận làm phiên khi gọi app: bị từ chối 401 trên mọi route (SPEC-1/R-07) | SRC-1#L308, SRC-119#L21 |
| R-12 | Mọi ticket mở, phiên SSO, mã ủy quyền đang chờ và access token đã cấp của alias bị hủy cùng phiên app ở mọi sự kiện kết thúc phiên của SPEC-1/R-10: đổi hoặc đặt lại mật khẩu (kể cả admin đặt mật khẩu tạm), đổi vai trò, đổi hub, tắt tài khoản, xóa alias, retire hub; của alias khác vẫn dùng được | SRC-1#L309, SRC-112#L32, SRC-112#L43, SRC-121#L19, SRC-121#L22 |
| R-13 | Mở file trong Google được cho phép đúng như đọc file đó trong app: file mang thẻ của alias (SPEC-9/R-02) qua; file hub sở hữu mà không mang thẻ của alias bị từ chối trước khi xét bằng chứng; file chia sẻ có bằng chứng được chia sẻ cho alias qua; cho tới khi có SPEC "Shared with me", bằng chứng duy nhất được nhận là quyền Drive ghi trực tiếp cho alias, mail mời không được nhận làm bằng chứng, vì vậy công tắc bằng chứng mail SPEC-4/R-23 chưa có gì để chặn ở đây; file của alias khác cùng hub, file trong thùng rác hay không tồn tại, và file chia sẻ không có bằng chứng bị từ chối với cùng câu trả lời "không tìm thấy"; mở file chỉ đi từ nút Mở trong app, không có chức năng dán link file | SRC-1#L303, SRC-1#L285, SRC-1#L362, SRC-112#L33, SRC-112#L43, SRC-113#L20, SRC-113#L23 |
| R-14 | Trước khi chuyển hướng, danh tính được cấp đúng vai trò alias có trên file và không bao giờ hơn: reader, commenter, writer giữ nguyên, owner hay organizer thành writer, vai trò không xác định được thành reader; quyền hiện có bằng hoặc cao hơn giữ nguyên, thấp hơn được nâng, lần mở lặp lại với quyền đủ không ghi gì; không lần cấp nào gửi email cho chủ file hay danh tính; file mang thẻ của chính alias (chủ là hub) cho danh tính quyền writer; không bao giờ cấp quyền nào trên thư mục (thư mục không mở trong Google, R-15), để mục con của alias khác cùng hub không lộ; cấp quyền thất bại vì lý do khác chủ tắt chia sẻ lại thì dùng chung thông báo của R-17; quyền đã cấp cho danh tính bị thu hồi, hay hạ xuống vai trò mới của alias, ngay khi alias mất hoặc bị hạ quyền trên file qua một thao tác của app, kể cả mọi sự kiện kết thúc phiên của R-12 làm alias mất quyền trên file; và không quá 15 phút (N-06) sau khi alias bị gỡ quyền trực tiếp, bị hạ vai trò, file bị chuyển chủ trực tiếp, hoặc file vào thùng rác hay bị xóa do thay đổi làm thẳng trong Google, không chờ lần mở kế tiếp; thu hồi hay hạ lỗi thì thử lại ở mỗi lượt đối soát cho tới khi xong và báo vận hành khi lỗi hai lượt liên tiếp | SRC-1#L304, SRC-1#L89, SRC-112#L34, SRC-112#L35, SRC-112#L36, SRC-112#L37, SRC-112#L43, SRC-113#L19, SRC-113#L23, SRC-125#L18, SRC-125#L21, SRC-127#L18, SRC-127#L21, SRC-128#L18, SRC-128#L21, SRC-131#L18, SRC-131#L21 |
| R-15 | Docs, Sheets, Slides mở trong trình soạn của Google, loại file khác mở trong trình xem Drive, thư mục không mở trong Google (dòng thư mục không có nút Mở trong Google và yêu cầu mở một thư mục đã qua kiểm quyền R-13 bị từ chối vì là thư mục, không ticket nào được cấp, kể cả thư mục người ngoài chia sẻ; thư mục không qua R-13 nhận cùng câu "không tìm thấy" như mọi file; thư mục chỉ mở trong app); đích không phải https trên đúng host Docs hay Drive của Google bị từ chối trước mọi chuyển hướng; id file chứa "/" hay ".." không thêm được đoạn path vào đích; trình duyệt đi qua trang chọn tài khoản của Google với địa chỉ danh tính điền sẵn và đích đã kiểm làm trang tiếp theo, đích không an toàn không bao giờ được bọc vào đó; lần mở đầu trong một trình duyệt tốn tối đa một lần bấm "Tiếp" và không mật khẩu, lần sau không cần bấm khi phiên Google còn; file mở trong tab mới; trình duyệt chặn tab mới thì app hiện một link để người dùng tự bấm, không mở trong tab hiện tại | SRC-1#L241, SRC-1#L242, SRC-1#L89, SRC-112#L38, SRC-112#L43, SRC-131#L18, SRC-131#L21 |
| R-16 | Doc và Sheet mới alias bắt đầu được chính app tạo với tên mặc định, chủ là hub, gán cho alias, nằm trong thư mục gốc của alias (SPEC-9/R-01), rồi mới mở trong Google; file đó hiện trong danh sách file của alias; alias đã chạm hạn mức dung lượng thì không tạo và dùng thông báo của SPEC-9/R-08; đây là nơi duy nhất quy định việc tạo Doc và Sheet mới | SRC-1#L243, SRC-112#L39, SRC-112#L43 |
| R-17 | Không mở được thì app giải thích trong app thay vì đưa trình duyệt tới trang lỗi Google: chủ file tắt chia sẻ lại và chưa có quyền cấp trước thì thông báo nêu tên file và chủ, không trách người dùng, gợi ý hỏi chủ, và đề nghị trình xem trong app khi loại file xem trước được (SPEC-9/R-16); khóa ký hay cài đặt SSO không dùng được thì báo đăng nhập Google không dùng được và không chuyển hướng sang Google; file đã được cấp trước vẫn mở được sau khi chủ tắt chia sẻ lại; mọi thông báo lỗi khi mở file hiện bằng hộp thoại ngay tại nút đã bấm, tên file hay tên chủ dài cắt theo quy tắc của SRC-78; mỗi trang lỗi SSO (ticket không hợp lệ, phiên SSO hết hạn, không đủ điều kiện) có nút "Về app" | SRC-1#L244, SRC-112#L40, SRC-112#L43 |
| R-18 | Nút mở nêu địa chỉ danh tính mà file sẽ mở dưới tên đó trước khi người dùng rời app; trước lần cấp đầu tiên trên file hub không sở hữu, người dùng được báo địa chỉ này sẽ hiện cho chủ file và chỉ tiếp tục sau khi đồng ý; từ chối thì không ghi quyền nào; lần đồng ý được nhớ theo alias và file; lần mở lại file đã đồng ý và mọi lần mở file hub sở hữu không hỏi gì | SRC-1#L93, SRC-1#L245 |
| R-19 | Khóa ký riêng và client secret SSO nằm trong kho bí mật riêng, ngoài mã nguồn và cấu hình ứng dụng, chỉ danh tính runtime của backend đọc được; thiếu hay hỏng khóa thì không ký token nào và lỗi chỉ nêu vị trí khóa, không bao giờ nêu nội dung | SRC-1#L310, SRC-1#L313 |
| R-20 | Khóa công khai được công bố không cần xác thực ở endpoint JWKS, mỗi khóa có đúng các trường alg, e, kid, kty, n, use, với use sig và alg RS256, không có d, p, q, dp, dq, qi; kid là thumbprint RFC 7638 của khóa, giữ nguyên qua các lần gọi và khởi động lại, khác nhau giữa các khóa; khóa không dùng được thì endpoint JWKS và endpoint token trả lỗi dịch vụ không sẵn sàng | SRC-1#L311 |
| R-21 | Thay khóa ký không gián đoạn và không đổi mã: trong thời gian chồng lấn JWKS công bố cả khóa cũ và mới với kid khác nhau, token mới ký bằng khóa mới, khóa cũ rút khi không còn token nào ký bằng nó còn dùng được (R-04: tối đa 300 giây sau token cuối cùng ký bằng khóa cũ); khóa mới được công bố trong JWKS trước, và app chỉ ký bằng nó sau khi hết thời gian cache JWKS của Google | SRC-1#L365, SRC-1#L299, SRC-112#L40, SRC-112#L43 |
| R-22 | Mọi sự kiện của nhà cung cấp đăng nhập (lấy discovery và JWKS, tạo và gỡ danh tính, cấp quyền file với alias, file, vai trò và có ghi quyền hay không, thu hồi hay hạ quyền file của danh tính kể cả khi thất bại với alias, file, vai trò cũ và mới và nguyên nhân là thao tác của app hay đối soát, đổi ticket, authorize với alias, danh tính và file, cấp token) và mọi lần từ chối kèm lý do đều ghi một bản ghi audit có cấu trúc nêu alias và danh tính khi có, không bao giờ ghi client secret, mã, ticket, giá trị cookie, access token hay JWT | SRC-1#L92, SRC-1#L312, SRC-128#L18, SRC-128#L21 |
| R-23 | Khi chuyển hệ thống, app mới giữ nguyên issuer, đường dẫn endpoint, client id và secret của app cũ trên alias-mail.inapps.net; hồ sơ SSO trong Google Admin không phải sửa; khóa ký được phép mới vì Google đọc khóa công khai qua JWKS (R-20), và khóa mới đó đi theo R-21: công bố trước, chờ hết thời gian cache JWKS của Google rồi mới ký; issuer là https://alias-mail.inapps.net, đường dẫn giữ như app cũ: /.well-known/openid-configuration và các endpoint dưới /oidc/; trước khi cắt chuyển, toàn bộ luồng F-01 được chạy thử trên staging | SRC-108#L21, SRC-108#L34, SRC-110#L21, SRC-110#L24, SRC-112#L40, SRC-112#L43 |

<!-- decision: R-02 -->
| C: redirect URI đúng bằng callback đã đăng ký | C: client id là client đã cấu hình | C: response type = code | C: scope chứa openid | C: có PKCE challenge S256 | A: kết quả |
| --- | --- | --- | --- | --- | --- |
| N | - | - | - | - | trang lỗi, không chuyển hướng |
| Y | N | - | - | - | trang lỗi, không chuyển hướng |
| Y | Y | N | - | - | trang lỗi, không chuyển hướng |
| Y | Y | Y | N | - | trang lỗi, không chuyển hướng |
| Y | Y | Y | Y | N | trang lỗi, không chuyển hướng |
| Y | Y | Y | Y | Y | nhận yêu cầu, tiếp tục kiểm R-06 |

<!-- decision: R-03 -->
| C: client xác thực đúng | C: grant = authorization_code | C: mã tồn tại và chưa dùng | C: tuổi mã <= 60 giây | C: PKCE verifier khớp | A: kết quả |
| --- | --- | --- | --- | --- | --- |
| N | - | - | - | - | invalid_client, mã giữ nguyên |
| Y | N | - | - | - | từ chối grant, mã giữ nguyên |
| Y | Y | N | - | - | invalid_grant |
| Y | Y | Y | N | - | invalid_grant, mã hết hạn |
| Y | Y | Y | Y | N | invalid_grant, mã vẫn đổi được |
| Y | Y | Y | Y | Y | cấp ID token, mã đã đổi |

<!-- decision: R-06 -->
| C: có phiên SSO gắn một alias | C: alias có danh tính ghi nhận | A: kết quả |
| --- | --- | --- |
| N | - | không đủ điều kiện, không ký |
| Y | N | không đủ điều kiện, không ký |
| Y | Y | cấp mã cho danh tính của alias trong phiên |

<!-- decision: R-13 -->
| C: file tồn tại và không trong thùng rác | C: file mang thẻ của alias | C: hub sở hữu file | C: Drive ghi quyền trực tiếp cho alias | A: kết quả |
| --- | --- | --- | --- | --- |
| N | - | - | - | không tìm thấy |
| Y | Y | - | - | cho mở |
| Y | N | Y | - | không tìm thấy |
| Y | N | N | N | không tìm thấy |
| Y | N | N | Y | cho mở |

<!-- decision: R-14 -->
| C: danh tính đã có quyền bằng hoặc cao hơn vai trò cần | A: kết quả |
| --- | --- |
| Y | không ghi gì |
| N | ghi hoặc nâng quyền tới đúng vai trò cần, không gửi email |

<!-- decision: R-18 -->
| C: hub sở hữu file | C: alias đã đồng ý cho file này | A: kết quả |
| --- | --- | --- |
| Y | - | không hỏi |
| N | Y | không hỏi |
| N | N | hỏi đồng ý trước khi cấp quyền |

## 6. Permissions

<!-- Columns after Action are actors: BRIEF-n/A-nn. Cells: Y, N, or a rule code (R-nn) meaning "allowed when that rule holds". -->

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin | BRIEF-1/A-03 Workspace admin |
| --- | --- | --- | --- | --- |
| P-01 | Mở file trong Google | R-13 | N | N |
| P-02 | Tạo Doc hay Sheet mới mở trong Google | R-16 | N | N |
| P-03 | Được app xác nhận danh tính với Google | R-06 | N | N |
| P-04 | Gán hồ sơ SSO trỏ tới app cho OU | N | N | R-07 |
| P-05 | Lấy ticket mở | R-08 | N | N |

## 7. Flows

### F-01 Mở file trong Google

1. Alias thấy nút mở trên file, nút nêu địa chỉ danh tính file sẽ mở dưới tên đó (R-18).
2. Alias bấm mở; trong lúc app kiểm quyền, tạo danh tính, cấp quyền và cấp ticket, nút chuyển sang trạng thái đang xử lý và bị khóa cho tới khi tab mới mở hoặc có lỗi (SRC-111#L22, SRC-111#L24); alias từ chối đồng ý ở bước 4 thì nút mở lại (SRC-112#L40, SRC-112#L43).
3. App kiểm quyền như khi đọc (R-13); không qua thì báo "không tìm thấy" (F-05).
4. File hub không sở hữu và alias chưa đồng ý: hộp đồng ý báo địa chỉ danh tính sẽ hiện cho chủ file; alias từ chối thì dừng, không ghi quyền (R-18).
5. Alias chưa có danh tính thì app tạo (SPEC-10/R-02); không suy ra được địa chỉ (SPEC-10/R-01), địa chỉ bị chiếm (SPEC-10/R-05) hay hết hạn mức miễn phí (SPEC-10/R-06) thì dừng với thông báo của SPEC-10, không cấp ticket (F-05).
6. App cấp cho danh tính đúng vai trò của alias (R-14); không cấp được vì chủ tắt chia sẻ lại thì F-06.
7. App kiểm đích (R-15), cấp ticket mở (R-08, P-05); trình duyệt mở tab mới, đổi ticket lấy phiên SSO (R-09, X-01).
8. Trình duyệt qua trang chọn tài khoản của Google với địa chỉ danh tính điền sẵn (R-15).
9. Google gọi authorize (R-02, R-06, X-09), nhận mã, đổi lấy ID token (R-03, R-04, X-04), có thể gọi userinfo (R-05); file mở trong trình soạn hay trình xem của Google.

### F-02 Thay khóa ký

1. Operator đưa khóa mới vào kho bí mật (R-19).
2. JWKS công bố cả hai khóa, token vẫn ký bằng khóa cũ (R-20, R-21).
3. Hết thời gian cache JWKS của Google, app bắt đầu ký bằng khóa mới (R-21).
4. Hết thời gian chồng lấn thì Operator rút khóa cũ, JWKS chỉ còn khóa mới (R-21).

### F-03 Cắt chuyển từ app cũ

1. App mới chạy trên alias-mail.inapps.net với issuer, đường dẫn endpoint, client id và secret của app cũ (R-23).
2. Danh tính có sẵn đã được nhận lại (SPEC-10/R-07).
3. Google đọc JWKS mới; alias mở file như F-01 mà hồ sơ SSO không đổi (R-23).

### F-04 Tạo Doc hay Sheet mới

1. Alias chọn tạo Doc hay Sheet (P-02).
2. App tạo file, chủ là hub, gán cho alias (R-16); file hiện trong danh sách file của alias.
3. App mở file như F-01 từ bước 5.

### F-05 Từ chối và lỗi khi mở

1. File không qua R-13: thông báo "không tìm thấy", giống hệt cho file không tồn tại; không ticket nào được cấp.
2. Phiên là admin: từ chối theo SPEC-1/R-16 (P-01, P-05).
3. Khóa ký hay cài đặt SSO không dùng được: hộp thoại tại nút mở báo đăng nhập Google không dùng được, không chuyển hướng (R-17, R-19).
6. File chia sẻ chỉ có mail mời, không có quyền Drive ghi cho alias: "không tìm thấy", không ticket nào được cấp (R-13).
4. Ticket hết hạn hay đã dùng: trang lỗi "ticket không hợp lệ" (R-08, X-02).
5. Phiên SSO quá 300 giây khi Google gọi authorize: trang lỗi có nút "Về app", không chuyển hướng (R-09, R-17, X-10).
7. Trình duyệt chặn tab mới: app hiện link để người dùng tự bấm (R-15).

### F-06 Chủ file tắt chia sẻ lại

1. Danh tính chưa có quyền trên file và chủ file đã tắt chia sẻ lại: thông báo trong app nêu tên file và chủ, không trách người dùng, gợi ý hỏi chủ (R-17).
2. Loại file xem trước được (SPEC-9/R-16): thông báo kèm lựa chọn mở trình xem trong app.
3. Danh tính đã có quyền từ trước: file mở trong Google như F-01 (R-17).

## 8. Acceptance criteria

Ví dụ dùng alias an@inapps.net, danh tính an.doc@inapps.net (dạng địa chỉ theo SRC-1#L235), alias cùng hub binh@inapps.net.

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | Issuer và client SSO đã cấu hình | Gọi URL discovery chuẩn không kèm xác thực | Tài liệu nêu issuer, endpoint authorization, token, userinfo, JWKS, response type code, RS256, scope openid email profile, client_secret_basic và client_secret_post, PKCE S256 | R-01 |
| AC-02 | Lần lượt: issuer chưa cấu hình, client id SSO chưa cấu hình, client secret SSO chưa cấu hình | Gọi URL discovery trong từng trường hợp | Mỗi lần lỗi dịch vụ không sẵn sàng "chưa cấu hình"; không có tài liệu thiếu trường nào | R-01 |
| AC-03 | Issuer và client đã cấu hình | Gọi discovery rồi JWKS | Audit có đúng hai bản ghi, một cho discovery, một cho JWKS | R-01, R-22 |
| AC-04 | Phiên SSO của an, 30 giây tuổi; yêu cầu authorize đủ năm điều kiện | Google gọi authorize | App chuyển hướng về callback Google kèm một mã ủy quyền cho an.doc@inapps.net | R-02, R-06, X-09, F-01, P-03 |
| AC-05 | Phiên SSO hợp lệ | Authorize với redirect URI trên host giả accounts.google.com.evil.example | Trang lỗi; không có chuyển hướng nào | R-02 |
| AC-06 | Phiên SSO hợp lệ | Authorize với redirect URI lần lượt thêm đoạn path, có "..", thêm query, thêm fragment, dùng http, có dấu cách ở cuối, và rỗng | Mỗi lần là trang lỗi; không lần nào chuyển hướng | R-02 |
| AC-07 | Phiên SSO hợp lệ | Authorize với client id khác client đã cấu hình | Trang lỗi; không có chuyển hướng | R-02 |
| AC-08 | Phiên SSO hợp lệ | Authorize với response type token, id_token, rồi "code id_token" | Mỗi lần là trang lỗi; không cấp mã | R-02 |
| AC-09 | Phiên SSO hợp lệ | Authorize với scope "email profile" không có openid | Trang lỗi; không cấp mã | R-02 |
| AC-10 | Phiên SSO hợp lệ | Authorize không có PKCE challenge, rồi với method plain | Mỗi lần là trang lỗi; không cấp mã | R-02 |
| AC-11 | Mã cấp cho an.doc@inapps.net 60 giây trước, client và verifier đúng | Google gọi token | Nhận ID token và access token mờ kiểu Bearer với expires_in 300; mã chuyển sang đã đổi | R-03, X-04, N-02 |
| AC-12 | Mã cấp 61 giây trước, client và verifier đúng | Google gọi token | invalid_grant; không có ID token | R-03, X-07, N-02 |
| AC-13 | Mã cấp 10 giây trước, và một mã cấp 70 giây trước | Gọi token với client secret sai, rồi với client id rỗng, cho từng mã | Mỗi lần nhận invalid_client; mã 10 giây vẫn đổi được ngay sau đó bằng client đúng | R-03, X-05 |
| AC-14 | Mã cấp 10 giây trước, client đúng | Gọi token với grant refresh_token, rồi với grant authorization_code và verifier đúng | Lần đầu bị từ chối, không có ID token; lần sau nhận ID token | R-03, X-12 |
| AC-15 | Một mã đã đổi và một mã không tồn tại | Gọi token với từng mã | Cả hai nhận invalid_grant với câu chữ giống hệt | R-03 |
| AC-16 | Mã cấp 10 giây trước, client đúng | Gọi token với verifier sai, rồi 5 giây sau với verifier đúng | Lần đầu nhận invalid_grant; lần sau nhận ID token | R-03, X-06, X-04 |
| AC-76 | Mã cấp 5 giây trước, client đúng | Gọi token 10 lần liên tiếp với verifier sai, rồi một lần với verifier đúng, tất cả trong 60 giây | 10 lần đầu nhận invalid_grant, không lần nào bị chặn vì số lần thử; lần cuối nhận ID token | R-03 |
| AC-77 | Một ticket và một mã cấp lúc 10:00:00.000 | Đổi ticket lúc 10:01:00.000 và đổi mã lúc 10:01:00.000; với cặp khác đổi lúc 10:01:00.001 | Lúc 10:01:00.000 cả hai được nhận; lúc 10:01:00.001 ticket nhận "ticket không hợp lệ" và mã nhận invalid_grant | R-03, R-08, X-01, X-02, X-04, X-07 |
| AC-17 | Mã hợp lệ | Gọi token thành công và gọi token thất bại | Cả hai phản hồi đánh dấu không được cache | R-03 |
| AC-18 | ID token cấp cho an | Giải mã token | Có đúng kid, iss là issuer của app, aud là client id SSO, sub và email là an.doc@inapps.net, email_verified true; exp trừ iat không quá 300; kid có trong JWKS | R-04, N-04 |
| AC-19 | Một authorize có nonce "n-123", một authorize không có nonce | Đổi từng mã lấy token | ID token thứ nhất có nonce "n-123"; ID token thứ hai không có claim nonce | R-04 |
| AC-20 | Mã hợp lệ | Gọi token kèm yêu cầu alg none, alg HS256 và thời hạn 3600 giây | ID token vẫn ký RS256 và exp trừ iat không quá 300; expires_in của phản hồi vẫn là 300 | R-04, R-05 |
| AC-21 | Phiên của an | Đổi mã lấy token | Claim email của ID token là an.doc@inapps.net, không phải an@inapps.net hay địa chỉ hub | R-04 |
| AC-22 | Access token mờ app cấp cho an ở bước đổi mã | Gọi userinfo với token đó | Trả sub, email an.doc@inapps.net và email_verified true; phản hồi không được cache | R-05 |
| AC-23 | Access token bị sửa một ký tự, chuỗi chưa từng cấp, JWT giả ký alg none, ID token thật của an dùng làm bearer | Gọi userinfo với từng token | Mỗi lần HTTP 401 invalid_token | R-05, SRC-120#L21 |
| AC-24 | Không có bearer token | Gọi userinfo | HTTP 401 | R-05 |
| AC-25 | Phiên SSO của an | Authorize với login_hint lần lượt binh.doc@inapps.net, địa chỉ hub, địa chỉ admin, địa chỉ ngoài công ty | Mỗi mã cấp ra chỉ cho an.doc@inapps.net | R-06 |
| AC-26 | Request authorize không kèm cookie phiên SSO, kèm cookie phiên SSO không gắn alias nào, và kèm phiên SSO của alias chưa có danh tính | Google gọi authorize với từng request | Mỗi lần từ chối "không đủ điều kiện"; không token nào được ký; audit ghi lý do | R-06, R-22 |
| AC-73 | Phiên app của admin | Gọi chức năng SSO (xin ticket mở, rồi gọi authorize với phiên app đó) | Mỗi lần bị từ chối với thông báo login admin không có hộp thư; không ticket, không mã | R-06, P-03 |
| AC-27 | Một hub được thêm sau khi triển khai, không đổi mã | Phiên của hub đó gọi authorize | Từ chối "không đủ điều kiện" | R-06 |
| AC-28 | Workspace admin vừa chuyển một OU nhân viên sang chỗ khác trong Google Admin; nhân viên chi@inapps.net thuộc OU đó | Chi đăng nhập Google bằng mật khẩu riêng, rồi một người ngoài gửi thư "probe-sso" tới chi@inapps.net | Google không chuyển chi sang app; chi vào được Gmail và thấy thư "probe-sso"; Google Admin cho thấy hồ sơ SSO chỉ gán ở OU danh tính | R-07, P-04 |
| AC-29 | Danh sách mọi route của app; phiên alias an và phiên admin | Tìm route đọc hay ghi cài đặt SSO hoặc OU của Google Admin, rồi gọi thử đường dẫn "/api/admin/sso-profile" bằng từng phiên | Danh sách không có route nào như vậy; mỗi lần gọi bị từ chối với 404; hồ sơ SSO trong Google Admin không đổi | P-04 |
| AC-30 | Ticket mở cấp cho an 60 giây trước | Trình duyệt đổi ticket | Phiên SSO được tạo; ticket chuyển sang đã đổi | R-08, X-01, N-01 |
| AC-31 | Ticket mở cấp cho an 61 giây trước | Trình duyệt đổi ticket | Lỗi "ticket không hợp lệ"; không tạo phiên SSO | R-08, X-02, N-01 |
| AC-32 | Phiên admin | Xin ticket mở cho một file | Bị từ chối với thông báo login admin không có hộp thư (SPEC-1/R-16); không có ticket | R-08, P-05, F-05 |
| AC-33 | Một ticket không tồn tại, một ticket đã đổi, một ticket hết hạn | Đổi từng ticket | Cả ba nhận cùng lỗi "ticket không hợp lệ" | R-08 |
| AC-34 | Ticket hợp lệ của an | Đổi ticket | Giá trị phiên SSO không bằng và không chứa token phiên app của an | R-08 |
| AC-78 | An xin ticket mở trên trình duyệt A lúc 10:00:00 | Trình duyệt B (không có phiên app của an) đổi ticket lúc 10:00:20, rồi trình duyệt A đổi lại ticket đó | Trình duyệt B nhận phiên SSO; lần đổi ở trình duyệt A nhận "ticket không hợp lệ" | R-08, R-10 |
| AC-35 | Ticket cấp cho file X với đích Docs của X | Request đổi ticket gửi kèm một đích khác | Trình duyệt vẫn tới đích Docs của X | R-08 |
| AC-36 | Ticket hợp lệ | Đổi ticket | Cookie phiên SSO có HttpOnly, Secure, SameSite=Lax, không có Domain, hạn 300 giây, path là path của endpoint SSO | R-09, N-03 |
| AC-37 | Trình duyệt thật vừa đổi ticket | Google chuyển hướng cross-site về endpoint authorize | Cookie phiên SSO tới được endpoint authorize | R-09 |
| AC-38 | Request authorize kèm cookie có tên chứa tên cookie SSO làm tiền tố, và một request kèm hai cookie trùng tên | Google gọi authorize | Cookie khác tên bị bỏ qua; với hai cookie trùng tên chỉ cookie đầu tiên được dùng | R-09 |
| AC-39 | Phiên SSO 300 giây tuổi và phiên SSO 301 giây tuổi | Google gọi authorize với từng phiên | Phiên 300 giây được nhận; phiên 301 giây nhận trang lỗi, không chuyển hướng | R-09, X-09, X-10, F-05, N-03 |
| AC-40 | Một mã hợp lệ | Hai request token song song cùng mã và verifier | Đúng một request nhận ID token; lần gọi sau đó bị từ chối | R-10 |
| AC-41 | Một ticket hợp lệ | Hai request đổi ticket song song | Đúng một request tạo phiên SSO | R-10 |
| AC-42 | Một ticket, một giá trị cookie phiên SSO, một mã ủy quyền và một access token của an | Dùng từng cái làm bearer token gọi mail, Drive, lịch, đổi mật khẩu và một route admin | Mỗi lần HTTP 401 | R-11 |
| AC-43 | An có một ticket, một phiên SSO, một mã đang chờ | An đổi mật khẩu rồi dùng từng cái | Cả ba bị từ chối | R-12, X-03, X-08, X-11 |
| AC-44 | An có một ticket, một phiên SSO, một mã đang chờ | Admin xóa an rồi dùng từng cái | Cả ba bị từ chối | R-12 |
| AC-79 | An có một ticket, một phiên SSO, một mã đang chờ, lặp lại cho từng sự kiện | Lần lượt: admin đặt mật khẩu tạm cho an, admin đổi vai trò an, admin đổi hub của an, admin tắt tài khoản an, hub của an bị retire; sau mỗi sự kiện dùng ticket, phiên SSO và mã | Sau mỗi sự kiện cả ba bị từ chối | R-12, X-03, X-08, X-11 |
| AC-45 | An và binh đều có ticket, phiên SSO, mã đang chờ | An đổi mật khẩu | Ticket, phiên SSO và mã của binh vẫn dùng được | R-12 |
| AC-46 | File mang thẻ của an | An bấm mở | Trình duyệt sang Google với file đó | R-13, P-01, F-01 |
| AC-47 | File của binh, một file trong thùng rác, một id không tồn tại, một file chia sẻ không có bằng chứng chia sẻ cho an | An mở từng file bằng nút Mở trong app (gửi id file trực tiếp tới app với file của binh) | Mỗi lần nhận cùng câu trả lời "không tìm thấy", không phân biệt được với nhau; không ticket nào được cấp | R-13, F-05 |
| AC-48 | File của người ngoài hub, Drive ghi quyền reader trực tiếp cho an@inapps.net | An bấm mở | Trình duyệt sang Google với file đó | R-13 |
| AC-74 | File hub sở hữu mang thẻ của binh, và một mail mời hợp lệ gửi an chia sẻ file đó; một file hub sở hữu không mang thẻ alias nào | An mở từng file | Mỗi lần "không tìm thấy" như file không tồn tại; không ticket, không ghi quyền | R-13 |
| AC-75 | Công tắc bằng chứng mail đang bật; file X của người ngoài chỉ có mail mời gửi an, Drive không ghi quyền cho an; file Y được Drive ghi quyền cho an | An mở X rồi Y | X nhận "không tìm thấy", không ticket; Y mở trong Google | R-13, F-05 |
| AC-49 | Phiên admin | Mở một file trong Google và tạo Doc mới | Mỗi lần bị từ chối theo SPEC-1/R-16; không gì được tạo | P-01, P-02, F-05 |
| AC-50 | An có vai trò reader, commenter, writer, owner, và một vai trò không xác định trên năm file | An mở từng file | Danh tính nhận reader, commenter, writer, writer, reader | R-14 |
| AC-51 | Danh tính đã có writer trên file A, reader trên file B; an có writer trên cả hai | An mở A rồi B, rồi mở lại B | A không đổi; B được nâng thành writer; lần mở lại B không ghi gì | R-14 |
| AC-52 | Danh tính chưa có quyền trên file | An mở file | Chủ file và danh tính không nhận email thông báo nào | R-14 |
| AC-80 | Doc "Ke hoach" mang thẻ của an, chủ là hub; danh tính chưa có quyền | An mở Doc | Danh tính nhận writer trên Doc | R-14 |
| AC-81 | Thư mục "Du an" mang thẻ của an chứa file của binh đặt vào trực tiếp trên Google; danh tính chưa có quyền gì trên thư mục | An xem dòng thư mục "Du an" trong Drive, kể cả khi chọn nhiều mục gồm thư mục và file | Dòng thư mục không có mục Mở trong Google trong menu và không có nút Mở trong Google; chọn nhiều mục có cả thư mục thì nút Mở trong Google không hiện; Enter hay mục Mở trên thư mục mở trong app | R-15, SRC-131#L21 |
| AC-104 | Thư mục "Du an" mang thẻ của an chứa file của binh đặt vào trực tiếp trên Google | An gọi thẳng yêu cầu mở "Du an" trong Google (không qua nút) | Yêu cầu bị từ chối vì là thư mục, không ticket nào được cấp; không quyền nào được ghi cho danh tính trên thư mục hay mục con; danh tính không thấy file của binh | R-14, R-15, SRC-131#L21 |
| AC-105 | Một thư mục của alias khác cùng hub, một thư mục người ngoài chia sẻ ghi trực tiếp cho an, một id thư mục không tồn tại | An gọi thẳng yêu cầu mở từng thư mục | Thư mục của alias khác và id không tồn tại nhận cùng câu "không tìm thấy" như mọi file không qua R-13; thư mục người ngoài chia sẻ bị từ chối vì là thư mục, không ticket nào | R-13, R-15, SRC-131#L21 |
| AC-82 | File ngoài hub mà hub chỉ có quyền reader, không thêm được cộng tác viên; danh tính chưa có quyền | An mở file | Hộp thoại tại nút mở nêu tên file và chủ, gợi ý hỏi chủ, giống thông báo của R-17; không sang trang lỗi Google; không ticket nào được cấp | R-14, R-17, F-05 |
| AC-53 | Một Doc, một Sheet, một Slides, một PDF | An mở từng mục | Doc, Sheet, Slides vào trình soạn tương ứng; PDF vào trình xem Drive; mỗi mục trong tab mới | R-15 |
| AC-54 | Đích trên host giả, đích http, đích javascript:, đích bắt đầu bằng "//", id file chứa "/" và ".." | App dựng đích cho từng trường hợp | Mỗi đích bị từ chối trước mọi chuyển hướng; không đích nào nằm trong địa chỉ trang chọn tài khoản | R-15 |
| AC-55 | Hồ sơ trình duyệt mới | An mở một Doc, rồi mở Doc khác trong cùng trình duyệt | Lần đầu tới Doc sau tối đa một lần bấm "Tiếp", không hỏi mật khẩu; lần sau không hỏi gì | R-15, F-01 |
| AC-83 | Trình duyệt của an chặn mở tab mới | An bấm mở một Doc | App hiện một link tới Doc trong hộp thoại; trang app hiện tại không bị thay; bấm link thì Doc mở trong tab mới | R-15, F-05 |
| AC-56 | An đang ở Drive của mình trong app | An tạo một Doc mới và một Sheet mới | Mỗi file mở trong trình soạn Google ở tab mới, mang tên mặc định, nằm trong thư mục gốc của an; chủ file là địa chỉ hub, không phải an.doc@inapps.net; cả hai hiện trong danh sách file của an | R-16, P-02, F-04 |
| AC-84 | An đã dùng hết hạn mức dung lượng (SPEC-9/R-08) | An tạo một Doc mới | Không file nào được tạo; an thấy thông báo hạn mức của SPEC-9/R-08; không tab nào mở | R-16, F-04 |
| AC-57 | Chủ file PDF ngoài hub tắt chia sẻ lại, danh tính chưa có quyền | An mở file | Thông báo trong app nêu tên file và chủ, không trách an, gợi ý hỏi chủ, kèm lựa chọn mở trình xem trong app; không sang trang lỗi Google | R-17, F-06 |
| AC-58 | Như AC-57 nhưng file là tệp HTML | An mở file | Thông báo nêu tên file và chủ, không kèm lựa chọn trình xem trong app | R-17, F-06 |
| AC-59 | Khóa ký thiếu | An bấm mở một file | Hộp thoại tại nút mở báo đăng nhập Google không dùng được; trình duyệt không sang Google | R-17, R-19, F-05 |
| AC-85 | Chủ file ngoài hub tắt chia sẻ lại; tên file dài 200 ký tự | An mở file | Thông báo hiện trong hộp thoại ngay tại nút đã bấm; tên file cắt theo quy tắc của SRC-78, không tràn khung | R-17, F-06 |
| AC-86 | Một ticket đã dùng, một phiên SSO 301 giây tuổi, một phiên SSO của alias chưa có danh tính | Trình duyệt tới từng trang lỗi SSO | Mỗi trang lỗi có nút "Về app"; bấm nút đưa trình duyệt về app | R-17, F-05 |
| AC-60 | Danh tính đã có quyền trên file, sau đó chủ tắt chia sẻ lại | An mở file | File mở trong Google | R-17, F-06 |
| AC-61 | File của an | An nhìn nút mở | Nút nêu "an.doc@inapps.net" trước khi an rời app | R-18, F-01 |
| AC-62 | File ngoài hub, an chưa đồng ý | An bấm mở rồi chọn không đồng ý | Hộp đồng ý báo an.doc@inapps.net sẽ hiện cho chủ file; sau khi từ chối không quyền nào được ghi; nút mở trở lại bấm được | R-18, F-01 |
| AC-63 | An đã đồng ý cho file ngoài hub X; file Y do hub sở hữu | An mở X lần nữa rồi mở Y | Không hộp đồng ý nào hiện | R-18 |
| AC-64 | Mã nguồn và cấu hình ứng dụng | Quét repo và cấu hình operator đọc được; một danh tính không phải backend đọc kho bí mật | Không chỗ nào chứa khóa riêng; lần đọc kho bị từ chối | R-19 |
| AC-65 | Khóa thiếu, rồi khóa hỏng | Google gọi token | Không token nào được ký; lỗi chỉ nêu vị trí khóa, không có nội dung khóa | R-19 |
| AC-66 | Một khóa đang dùng | Gọi JWKS hai lần và sau một lần khởi động lại | Mỗi khóa có đúng alg, e, kid, kty, n, use; không có d, p, q, dp, dq, qi; kid giống nhau qua ba lần | R-20 |
| AC-67 | Khóa không dùng được | Gọi JWKS và gọi token | Cả hai trả lỗi dịch vụ không sẵn sàng | R-20 |
| AC-68 | K2 được công bố cùng K1 lúc 09:00:00; thời gian cache JWKS của Google là T | Đăng nhập Google qua F-01 lúc 09:00:00 + T trừ 1 giây, rồi lúc 09:00:00 + T cộng 1 giây | JWKS có hai khóa kid khác nhau; token lần đầu mang kid K1, lần sau mang kid K2; cả hai lần đăng nhập thành công | R-21, F-02 |
| AC-69 | Token cuối ký bằng K1 cấp lúc 10:00:00 | Gọi JWKS lúc 10:04:59, rồi lúc 10:05:01 sau khi rút K1 | Lúc 10:04:59 JWKS còn K1 và K2; lúc 10:05:01 chỉ còn K2 | R-21 |
| AC-70 | Một lần F-01 thành công có tạo danh tính mới, một lần admin xóa alias gỡ danh tính, và một lần authorize bị từ chối | Đọc audit | Có bản ghi cho tạo danh tính, gỡ danh tính, cấp quyền (alias, file, vai trò, có ghi hay không), đổi ticket, authorize (alias, danh tính, file), cấp token; lần từ chối có lý do; không bản ghi nào chứa client secret, mã, ticket, giá trị cookie hay JWT | R-22 |
| AC-71 | App mới chạy trên alias-mail.inapps.net với issuer, endpoint, client id và secret của app cũ; hồ sơ SSO trong Google Admin chưa đổi | An mở một file | Google đăng nhập an.doc@inapps.net và file mở | R-23, F-03 |
| AC-72 | App mới dùng khóa ký mới, kid khác khóa của app cũ | Google lấy JWKS rồi đổi mã lấy token | Google xác minh token bằng khóa mới và đăng nhập thành công | R-23, F-03 |
| AC-87 | App mới chạy trên alias-mail.inapps.net | Gọi https://alias-mail.inapps.net/.well-known/openid-configuration | issuer là "https://alias-mail.inapps.net"; endpoint authorization, token, userinfo và JWKS đều nằm dưới https://alias-mail.inapps.net/oidc/ | R-23, F-03 |
| AC-88 | Kế hoạch cắt chuyển | Đối chiếu thứ tự các bước | Bước chạy thử F-01 trên staging hoàn tất đứng trước bước trỏ DNS alias-mail.inapps.net sang app mới | R-23, F-03 |
| AC-89 | An đã mở "Bao cao Q4" trong Google, an.nguyen.doc@inapps.net đang là writer trên file | Alias mất quyền trên file (file được giao cho binh), an không mở lại file | Ngay sau thay đổi, an.nguyen.doc@inapps.net không còn quyền nào trên "Bao cao Q4" mà không cần lần mở kế tiếp; một bản ghi audit thu hồi quyền ghi alias, file và vai trò bị gỡ | R-14, R-22 |
| AC-90 | Danh sách chức năng của app | Tìm chỗ dán link file để mở trong Google | Không có ô hay chức năng nào nhận link file; mở trong Google chỉ có ở nút Mở | R-13 |
| AC-91 | Hai access token thật của an, một bản ghi có issuer khác issuer của app, một bản ghi có audience khác client id SSO (tạo bằng cách sửa bản ghi lưu trong bài test) | Gọi userinfo với từng token | Mỗi lần HTTP 401 invalid_token | R-05 |
| AC-92 | Access token cấp cho an lúc T | Gọi userinfo ở T+299 giây, ở T+300 giây và ở T+301 giây | T+299 trả sub, email, email_verified; T+300 và T+301 trả HTTP 401 invalid_token | R-05, N-05, SRC-121#L18, SRC-122#L19, SRC-122#L23 |
| AC-93 | An có một access token đang còn hạn, lặp lại cho từng sự kiện với một access token cấp ngay trước sự kiện đó | Lần lượt: đổi mật khẩu, admin đặt mật khẩu tạm, đổi vai trò, đổi hub, tắt tài khoản, xóa an, retire hub; sau mỗi sự kiện gọi userinfo với access token cấp trước sự kiện | Sau mỗi sự kiện HTTP 401 invalid_token; access token của alias khác vẫn trả sub và email | R-12, SRC-121#L19 |
| AC-94 | Mã đã đổi thành công lúc T lấy access token | Hai ca: (a) gọi token lần hai với cùng mã, client và verifier đúng ở T+30 giây; (b) gọi token lần hai ở T+30 giây với verifier sai; rồi gọi userinfo với access token của lần đầu | (a) lần hai nhận invalid_grant, userinfo với access token lần đầu trả HTTP 401 invalid_token; (b) lần hai nhận invalid_grant, userinfo với access token lần đầu vẫn trả sub và email | R-03, SRC-121#L19, SRC-122#L18, SRC-122#L23 |
| AC-96 | An.nguyen.doc@inapps.net đang là writer trên "Bao cao Q4"; chủ file gỡ quyền của an trực tiếp trong Google lúc T (không qua app) | Đo lúc T+15 phút | Lúc T+15 phút danh tính không còn quyền nào trên "Bao cao Q4" và có một bản ghi audit thu hồi nêu alias, file, vai trò bị gỡ; không có yêu cầu nào về trạng thái trước T+15 phút | R-14, R-22, N-06, SRC-125#L21, SRC-126#L21 |
| AC-97 | An.nguyen.doc@inapps.net đang là writer trên "Bao cao Q4"; chủ file hạ vai trò của an xuống reader trực tiếp trong Google lúc T | Đo lúc T+15 phút | Danh tính có vai trò reader trên "Bao cao Q4", không còn writer; một bản ghi audit nêu alias, file, vai trò cũ và vai trò mới | R-14, R-22, N-06, SRC-127#L21 |
| AC-98 | An.nguyen.doc@inapps.net đang là writer trên "Bao cao Q4"; chủ file bỏ file vào thùng rác trong Google lúc T, và ở ca khác xóa vĩnh viễn file | Đo lúc T+15 phút cho từng ca | Danh tính không còn quyền nào trên file ở cả hai ca; một bản ghi audit thu hồi cho mỗi ca | R-14, R-22, N-06, SRC-127#L21 |
| AC-99 | An.nguyen.doc@inapps.net đang là writer trên file ngoài hub "Bao cao Q4" mà alias an là chủ; an chuyển quyền chủ cho binh trực tiếp trong Google và binh gỡ quyền của an lúc T | Đo lúc T+15 phút | Danh tính không còn quyền nào trên file; một bản ghi audit thu hồi | R-14, R-22, N-06, SRC-127#L21 |
| AC-100 | An có file ngoài hub mà danh tính là writer | Admin tắt tài khoản an | Ngay trong thao tác tắt, danh tính không còn quyền nào trên file ngoài hub và trên file mang thẻ của an; một bản ghi audit thu hồi cho mỗi file | R-14, R-12, R-22, SRC-127#L21 |
| AC-101 | An có file ngoài hub mà danh tính là writer | Admin đổi hub của an | Ngay trong thao tác đổi hub, danh tính không còn quyền trên file ngoài hub; một bản ghi audit thu hồi cho mỗi file | R-14, R-12, R-22, SRC-127#L21 |
| AC-102 | An.nguyen.doc@inapps.net đang là writer trên "Bao cao Q4"; alias an mất quyền trên file; Google từ chối yêu cầu thu hồi trong hai lượt đối soát liên tiếp, lượt thứ ba thành công | Chạy ba lượt đối soát | Sau lượt hai có một cảnh báo tới hộp thư vận hành nêu alias và file; sau lượt ba danh tính không còn quyền; audit có hai bản ghi thu hồi thất bại và một bản ghi thành công, mỗi bản nêu nguyên nhân đối soát | R-14, R-22, SRC-128#L21 |
| AC-103 | An mất quyền trên hai file: một qua thao tác giao file trong app, một do chủ gỡ trực tiếp trong Google | Đọc audit sau khi danh tính hết quyền trên cả hai | Bản ghi thu hồi của file thứ nhất nêu nguyên nhân thao tác của app, của file thứ hai nêu nguyên nhân đối soát; cả hai nêu alias, file và vai trò bị gỡ; không bản ghi nào chứa access token | R-22, SRC-128#L21 |
| AC-95 | Một mã hợp lệ | Hai request token song song cùng mã, client và verifier đúng, rồi gọi userinfo với access token của request thắng | Đúng một request nhận access token; request thua nhận invalid_grant; userinfo với access token của request thắng vẫn trả sub và email | R-03, R-10, SRC-122#L18, SRC-122#L23 |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Hạn ticket mở | Thời gian từ lúc cấp | tối đa 60 giây | SRC-1#L305 |
| N-02 | Hạn mã ủy quyền | Thời gian từ lúc cấp | tối đa 60 giây | SRC-1#L298 |
| N-03 | Hạn phiên SSO | Thời gian sống của cookie | tối đa 300 giây | SRC-1#L306 |
| N-04 | Hạn ID token | exp trừ iat | tối đa 300 giây | SRC-1#L299 |
| N-05 | Hạn access token | Thời gian từ lúc cấp | tối đa 300 giây | SRC-121#L18, SRC-121#L22 |
| N-06 | Hạn thu hồi quyền của danh tính khi alias mất quyền làm thẳng trong Google | Thời gian từ lúc thay đổi trong Google tới lúc quyền của danh tính bị thu hồi, kể cả thời gian chạy | tối đa 15 phút, là trần cam kết | SRC-125#L21, SRC-126#L21 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |

## 11. Out of scope

- Tạo, nhận lại và gỡ danh tính: SPEC-10.
- Dán link file để mở trong Google (SRC-113#L20, SRC-113#L23).
- Chọn thư viện hay cách dựng nhà cung cấp đăng nhập: việc của DSN (đề xuất "không tự viết OIDC provider" ở SRC-3#L21).
- Dữ liệu shared Drive/Sheets/Docs của app cũ không chuyển (SRC-108#L31, SRC-108#L36).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-11-25 | Claude | Câu trả lời SRC-112: thay 12 CLARIFY; tuổi tính tới mili giây; verifier sai invalid_grant không giới hạn; ticket không gắn trình duyệt; R-12 mọi sự kiện SPEC-1/R-10; R-13 chỉ nhận quyền Drive ghi trực tiếp làm bằng chứng; R-14 file của mình thành writer, thư mục không cấp quyền, lỗi khác dùng thông báo R-17; R-15 link khi bị chặn tab; R-16 tên mặc định, thư mục gốc, hạn mức; R-17 hộp thoại, cắt tên, nút Về app; R-21 công bố trước rồi chờ cache; R-23 issuer và path, chạy thử staging; F-01 nút mở lại khi từ chối; thêm AC-76 tới AC-88; còn CLARIFY thu hồi quyền (câu 15) và dán link |
| 0.1.0 | 2026-11-25 | Claude | Outline từ BRIEF-1/C-69 tới BRIEF-1/C-75, SRC-108, SRC-109; detail lên full: lưới trạng thái ba máy, bảng quyết định R-02, R-03, R-06, R-13, R-14, R-18, 72 AC; áp review specs/review/SPEC-11-0.1.0.md: R-13 thêm từ chối file hub sở hữu và công tắc bằng chứng mail, R-11 mọi route, R-06 phiên SSO và thông báo admin, R-19 thêm client secret, X-05/X-07/X-12 theo bảng R-03, DF-13, bỏ AC-29 và ASM-01, thêm AC-73 tới AC-75, 13 CLARIFY |
| 0.1.0 | 2026-11-25 | HoaNguyen | Approved |
| 1.0.0 | 2026-11-29 | HoaNguyen | Approved revision of 0.1.0 (major): access token mờ thay JWT RS256 theo quyết định owner (SRC-119, SRC-118#L25) |
| 2.0.0 | 2026-11-29 | HoaNguyen | Approved revision of 1.0.0 (major): thu hồi quyền làm thẳng trong Google chậm tối đa 15 phút theo quyết định owner (SRC-125) |
| 3.0.0 | 2026-11-29 | HoaNguyen | Approved revision of 2.0.0 (major): thư mục không mở trong Google theo quyết định owner (SRC-131) |
| 3.0.1 | 2026-11-30 | HoaNguyen | Approved revision of 3.0.0 (patch): repin BRIEF-1 1.1.0 (K-31 thêm chữ ký, SRC-144); nội dung không đổi; review skipped: patch chỉ repin BRIEF-1 1.1.0, nội dung không đổi |
