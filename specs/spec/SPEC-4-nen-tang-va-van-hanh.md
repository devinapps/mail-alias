---
id: SPEC-4
title: Nền tảng và vận hành
version: 0.1.2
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
approved_hash: sha256:7d03917016cdd421250a93c0
---

# SPEC-4: Nền tảng và vận hành

<!-- Skyline SPEC (project flow, full): acceptance criteria, decision tables, exact guards and boundaries. One row, one fact. Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). Each unknown becomes a CLARIFY marker; never guess. -->

## 1. Scope

Hiện thực BRIEF-1/C-76, BRIEF-1/C-77, BRIEF-1/C-78, BRIEF-1/C-79, BRIEF-1/C-80, BRIEF-1/C-81, BRIEF-1/C-82, BRIEF-1/C-83, BRIEF-1/C-84, BRIEF-1/C-85. Phiên và vai trò thuộc SPEC-1. Health check delegation chạy theo yêu cầu từ khu admin (một hub và quản trị viên directory) thuộc SPEC-2/R-16; bước kiểm scope sau phát hành và theo lịch giám sát (từng scope, từng hub) thuộc R-06 của SPEC này. Tệp tạm của mail và giới hạn đính kèm theo từng tệp và từng thư thuộc SPEC-3. Mục tiêu cho lịch và Drive áp dụng từ pha phát hành có Calendar và Drive (SRC-6#L24).

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Môi trường | Production hoặc staging; mỗi môi trường có backend, kho dữ liệu, kho file, cấu hình, Google service account và hộp thư hub riêng | SRC-1#L366 |
| T-02 | Artifact phát hành | Một bản build duy nhất được đưa từ staging lên production | SRC-1#L367 |
| T-03 | Feature switch | Cài đặt bật hoặc tắt một tính năng, khai báo theo môi trường, mặc định tắt | SRC-1#L368 |
| T-04 | Bản ghi riêng của app | Tài khoản alias và admin, vai trò, danh sách hub, chỉ mục chia sẻ, nhật ký audit; không gồm phiên | SRC-1#L350 |
| T-05 | Dấu test | Đánh dấu dành riêng trên dữ liệu tạm do smoke test tạo | SRC-1#L372 |
| T-06 | Kiểm live | Bước sau triển khai: version live đúng artifact, một route được bảo vệ từ chối gọi không đăng nhập, web app gọi đúng backend của môi trường | SRC-1#L367 |
| T-07 | Hộp thư vận hành | Hộp thư riêng nhận mọi cảnh báo vận hành, không phụ thuộc hộp thư hub hay tài khoản cá nhân; địa chỉ là cài đặt theo môi trường | SRC-1#L353, SRC-6#L20, SRC-6#L21 |
| T-08 | Lên live | Một bản phát hành bắt đầu chạy trên production, dù kiểm live sau đó đạt hay lỗi | SRC-7#L38, SRC-7#L40 |
| T-09 | Bản mới hơn | Bản phát hành được build sau, theo thứ tự build | SRC-7#L38 |
| T-11 | Bản trước | Của một bản đang bị rollback: bản gần nhất lên live trước nó mà chưa rolled back (S-05); bản phát hành đầu tiên không có bản trước | SRC-10#L47, SRC-10#L53 |
| T-10 | Một năm | Từ một thời điểm tới cùng ngày giờ năm sau theo múi giờ công ty; thời điểm ngày 29/2 thì tới cùng giờ ngày 28/2 năm sau | SRC-1#L327, SRC-7#L43, SRC-8#L22, SRC-13#L41, SRC-13#L46 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | Release.version_id | text | có | bản live báo đúng artifact đã qua staging | SRC-1#L367, SRC-1#L348 |
| DF-02 | Setting | tên, giá trị, môi trường | có | R-04 | SRC-1#L368 |
| DF-03 | Limits.attachment_per_mail | byte | có | mặc định 25 MB, 1 MB = 1 048 576 byte, cấu hình được | SRC-1#L351, SRC-7#L35 |
| DF-04 | Limits.drive_upload | byte | có | mặc định 256 MB, 1 MB = 1 048 576 byte, cấu hình được | SRC-1#L351, SRC-7#L35 |
| DF-05 | Limits.unsent_upload_per_alias | byte | có | mặc định 50 MB, 1 MB = 1 048 576 byte, cấu hình được | SRC-1#L351, SRC-7#L35 |
| DF-06 | Limits.drive_quota_per_alias | byte | có | mặc định 10 GB, cấu hình được | SRC-1#L351, SRC-7#L35 |
| DF-07 | Backup | bản sao bản ghi riêng của app, thời điểm | có | R-07 | SRC-1#L350 |
| DF-08 | LogEntry | route, kết quả, thời gian xử lý, reference ID | có | R-17 | SRC-1#L326 |
| DF-09 | Company.timezone | tên múi giờ IANA | có | mặc định Asia/Ho_Chi_Minh, cấu hình được | SRC-1#L246 |
| DF-10 | Release.state | một trạng thái của máy "Bản phát hành" | có | mục 4 | SRC-1#L367, SRC-7#L38, SRC-7#L40 |
| DF-11 | Alert | hub hoặc tài khoản, bước kiểm hoặc scope; hoặc môi trường và chỉ số tài nguyên (CPU hoặc bộ nhớ); thời điểm, hộp thư vận hành nhận | có | R-11, R-12, R-06, R-24 | SRC-1#L353, SRC-1#L369, SRC-1#L370, SRC-19#L20 |
| DF-12 | AuditEntry | dùng cấu trúc của SPEC-1/DF-12 | có | R-18 | SRC-1#L327 |

## 4. States

| Code | Machine | State | Kind |
| --- | --- | --- | --- |
| S-01 | Bản phát hành | built | initial |
| S-02 | Bản phát hành | passed staging | normal |
| S-03 | Bản phát hành | live | normal |
| S-04 | Bản phát hành | failed | terminal |
| S-05 | Bản phát hành | rolled back | terminal |
| S-06 | Bản phát hành | replaced | normal |
| S-08 | Bản phát hành | live, kiểm lỗi | normal |

| Code | From | Event | Guard | To | Rules |
| --- | --- | --- | --- | --- | --- |
| X-01 | S-01 | chạy staging | staging_ok | S-02 | R-01, R-02 |
| X-02 | S-01 | chạy staging | not staging_ok | S-04 | R-02 |
| X-03 | S-02 | đưa lên production | deploy_ok and live_check_ok | S-03 | R-02 |
| X-04 | S-02 | đưa lên production | deploy_ok and not live_check_ok | S-08 | R-02 |
| X-09 | S-02 | đưa lên production | not deploy_ok | S-04 | R-02 |
| X-05 | S-03 | rollback | has_previous and not restored | S-05 | R-03 |
| X-10 | S-08 | rollback | has_previous | S-05 | R-02, R-03 |
| X-06 | S-06 | rollback | is_previous | S-03 | R-03 |
| X-07 | S-03 | bản mới hơn qua kiểm live | | S-06 | R-03 |
| X-12 | S-08 | chạy lại kiểm live | live_check_ok | S-03 | R-02 |
| X-13 | S-08 | chạy lại kiểm live | not live_check_ok | S-08 | R-02 |

Guard: `staging_ok` là mọi bước staging đạt; `deploy_ok` là mọi bước triển khai production đạt; `live_check_ok` là kiểm live (T-06) đạt và bước kiểm scope Gmail chạy sau phát hành (R-06) đạt ở mọi hub enabled không mang dấu "không truy cập được" (R-12); hub mang dấu không chặn phát hành nhưng vẫn được cảnh báo theo R-11 (SRC-11#L39, SRC-11#L42, SRC-13#L42, SRC-13#L46); `has_previous` là bản đang bị rollback có bản trước (T-11); `is_previous` là bản này là bản trước (T-11) của bản đang bị rollback; `restored` là đã có một lần rollback từ bản live đã qua kiểm live (X-05) sau lần gần nhất một bản qua kiểm live (X-03 hoặc X-12); rollback từ "live, kiểm lỗi" (X-10) không tính, để một bản live lỗi sau đó vẫn rollback được (SRC-13#L43, SRC-13#L46). Guard của X-10 cố ý không có `not restored`: bản ở "live, kiểm lỗi" luôn được rollback về bản trước (T-11) nếu có, kể cả khi đã có một lần rollback trước đó (v2 về v1, rồi v3 ở "live, kiểm lỗi" về v1), để production không bị kẹt ở bản lỗi; luật một bước của R-03 chỉ áp cho bản đã qua kiểm live (X-05) (SRC-12#L40, SRC-12#L43). X-05 và X-10 loại trừ nhau vì khởi từ hai trạng thái khác nhau (S-03, S-08). Sự kiện "rollback" áp dụng cho bản đang phục vụ production (bản ở S-08 nếu có, nếu không thì bản ở S-03) và cho bản trước được chọn làm đích; khi bản trước của một bản S-08 là bản đang ở S-03, bản đó giữ S-03 và version live trở về nó. Trong lúc một bản ở S-08, bản ở S-03 vẫn ở S-03 và là đích rollback; nó chỉ thành replaced (X-07) khi bản mới qua kiểm live (SRC-10#L45, SRC-10#L53). Sự kiện "chạy lại kiểm live" do Operator kích hoạt và chạy lại cả kiểm scope Gmail (SRC-10#L46, SRC-10#L53, SRC-11#L39, SRC-11#L42). Một lần phát hành kết thúc khi bản của nó ở live (đã qua kiểm live), failed hoặc rolled back; bản ở "live, kiểm lỗi" chưa kết thúc lần phát hành. Vì chỉ một lần phát hành chạy tại một thời điểm (R-02), không bản built hay passed staging nào còn khi một bản khác lên live, nên máy không có trạng thái outdated (SRC-11#L38, SRC-11#L42).

Lưới trạng thái × event (ô "từ chối" không đổi trạng thái):

| Trạng thái | chạy staging | đưa lên production | rollback | bản mới hơn qua kiểm live | chạy lại kiểm live |
| --- | --- | --- | --- | --- | --- |
| built | X-01 / X-02 | từ chối (R-01) | từ chối | không xảy ra: chỉ một lần phát hành chạy (R-02) | từ chối |
| passed staging | từ chối | X-03 / X-04 / X-09 | từ chối | không xảy ra: chỉ một lần phát hành chạy (R-02) | từ chối |
| live | từ chối | từ chối | X-05 khi has_previous and not restored; bản đầu tiên hoặc sau một lần rollback: từ chối (R-03); đích khi bản S-08 bị rollback: giữ S-03 | X-07 | từ chối (R-02) |
| live, kiểm lỗi | từ chối | từ chối | X-10 khi has_previous, kể cả sau một lần rollback trước đó; không có bản trước: từ chối (R-03) | không xảy ra: lần phát hành chưa kết thúc nên không bản mới nào chạy (R-02) | X-12 / X-13 |
| failed | từ chối | từ chối (R-02) | từ chối | không đổi | từ chối |
| rolled back | từ chối | từ chối (R-02) | từ chối | không đổi | từ chối |
| replaced | từ chối | từ chối | X-06 khi is_previous; bản khác: từ chối (R-03) | không đổi | từ chối |

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Staging tách hẳn production: không chung kho dữ liệu, kho file, bí mật hay hộp thư hub; mọi thay đổi phải đạt ở staging trước khi lên production; smoke test chạy ở staging không chạm hộp thư production nào | SRC-1#L366, SRC-1#L94 |
| R-02 | Pipeline tự động build một artifact và đưa chính artifact đó từ staging lên production; dừng ở bước lỗi đầu tiên với kết quả lỗi và cảnh báo tới hộp thư vận hành, không lặng lẽ bỏ qua bước nào; sau mỗi lần triển khai production chạy kiểm live (T-06); bản failed không được đưa lên production; khi kiểm live lỗi (kể cả kiểm scope Gmail sau phát hành lỗi, R-06) sau khi artifact đã lên live, pipeline không tự rollback mà dừng, cảnh báo hộp thư vận hành, bản đó ở "live, kiểm lỗi" và Operator rollback bằng tay (F-02) hoặc chạy lại kiểm live, đạt thì bản đó sang live (X-12), lỗi thì vẫn ở "live, kiểm lỗi" (X-13); bản live trước chỉ thành replaced khi bản mới qua kiểm live, trong lúc bản mới ở "live, kiểm lỗi" bản live trước vẫn là đích rollback; thiếu địa chỉ hộp thư vận hành thì pipeline từ chối chạy ngay ở bước kiểm cấu hình, trước khi build, và lỗi hiện trên pipeline (không gửi cảnh báo); tại một thời điểm chỉ một lần phát hành chạy: lần phát hành thứ hai bị từ chối tới khi lần đầu kết thúc, để chỉ một bản đi lên production tại một thời điểm; một lần phát hành kết thúc khi bản của nó lên live và qua kiểm live, hoặc failed, hoặc rolled back, còn ở "live, kiểm lỗi" thì chưa kết thúc; công tắc của R-23 không bị khóa này chặn; bản failed (kể cả failed vì lỗi tạm ở bước production) hay bản rolled back không được đưa lên lại bằng chính artifact đó mà luôn build bản mới và chạy lại staging, vì vậy mọi bản lên production đều vừa qua staging | SRC-1#L367, SRC-6#L21, SRC-7#L38, SRC-7#L40, SRC-7#L45, SRC-8#L70, SRC-8#L71, SRC-8#L80, SRC-9#L32, SRC-9#L33, SRC-10#L45, SRC-10#L46, SRC-10#L48, SRC-10#L53, SRC-11#L38, SRC-11#L39, SRC-11#L40, SRC-11#L42 |
| R-03 | Bản production trước đó, cấu hình của nó và một định dạng dữ liệu nó còn đọc được luôn sẵn có, để rollback một bước trong thời gian của N-01; chỉ rollback về bản trước (T-11): bản gần nhất lên live trước bản đang live, không tính bản đã rolled back; rollback về bản khác bị từ chối; bản phát hành đầu tiên không có bản trước, vì vậy rollback nó bị từ chối; sau rollback, version live bằng version của bản trước; với bản đã qua kiểm live (live), sau một lần rollback không được rollback tiếp (v2 về v1 rồi v1 về v0 bị từ chối) cho tới khi một bản mới qua kiểm live: rollback chỉ một bước tính từ lần phát hành gần nhất; chỉ rollback từ bản live đã qua kiểm live mới tính là lần rollback này, rollback từ "live, kiểm lỗi" thì không (SRC-13#L43); luật một bước này không áp cho bản ở "live, kiểm lỗi": bản đó luôn rollback được về bản trước (T-11) nếu có, kể cả sau một lần rollback trước đó (v2 về v1, rồi v3 ở "live, kiểm lỗi" về v1), để production không bị kẹt ở bản lỗi | SRC-1#L348, SRC-7#L39, SRC-7#L45, SRC-8#L72, SRC-8#L80, SRC-10#L47, SRC-10#L53, SRC-12#L40, SRC-12#L43, SRC-13#L43, SRC-13#L46 |
| R-04 | Mọi cài đặt runtime, gồm feature switch và địa chỉ hộp thư vận hành, đọc từ cấu hình theo môi trường nằm trong version control và được áp dụng toàn bộ mỗi lần phát hành; thiếu cài đặt bắt buộc thì app không khởi động, phát hành lỗi và báo tên cài đặt; feature switch không đặt thì tắt, và gỡ một feature switch khỏi cấu hình thì tắt tính năng mà không đổi code; không cài đặt nào chỉ nằm trong console hosting, không mặc định nào trong code trỏ tới một hộp thư hay một người cụ thể; không có màn hình nào trong app đổi cài đặt; ngoại lệ duy nhất là công tắc tắt bằng chứng mời mail của R-23: nó vẫn là một cài đặt trong cấu hình nhưng chỉ đổi bằng lệnh vận hành của R-23, và phát hành không ghi đè giá trị của nó | SRC-1#L368, SRC-1#L95, SRC-11#L40, SRC-11#L42, SRC-13#L21, SRC-13#L44, SRC-13#L46 |
| R-05 | Bí mật chỉ nằm trong kho bí mật được quản lý mà chỉ backend cùng môi trường đọc được, không bao giờ trong source control, artifact, cấu hình không phải bí mật hay kho file; cấu hình chỉ chứa tham chiếu tới kho bí mật; chỉ cấp những bí mật app thật sự dùng; quét bí mật toàn bộ lịch sử repo chạy ở mỗi thay đổi và kết quả phải là không tìm thấy gì, có phát hiện thì bước quét lỗi; xoay một bí mật chỉ cần cập nhật kho bí mật và khởi động lại | SRC-1#L313 |
| R-06 | Backend truy cập Google theo BRIEF-1/K-05: không key, refresh token hay token cá nhân nào được lưu; chỉ backend của chính môi trường đó dùng được danh tính này; backend mỗi môi trường chỉ mạo danh các hộp thư trong danh sách hub của chính môi trường đó, quản trị viên directory và bốn loại hộp thư của SPEC-2/R-15 (hộp thư kiểm tra, hộp thư liên kết của admin, hub ứng viên, hộp thư nhân viên đang chuyển đổi); yêu cầu mạo danh hộp thư khác bị từ chối và ghi log; không đường production nào phụ thuộc tài khoản Google của một nhân viên; các scope Google khai báo ở một chỗ; bước kiểm lấy token mới (không dùng cache) cho từng scope, từng hub, chạy sau mỗi lần phát hành, theo lịch giám sát và khi cần; mỗi lỗi nêu nguyên nhân có thể (scope chưa ủy quyền, API chưa bật, thiếu quyền Token Creator, hộp thư thiếu hoặc bị khóa) và gửi cảnh báo nêu tên scope trong một chu kỳ giám sát; kiểm scope Gmail chạy sau phát hành chỉ tính các hub enabled không mang dấu "không truy cập được" (R-12), và lỗi ở các hub đó thì tính như kiểm live lỗi (R-02); hub mang dấu không chặn phát hành nhưng vẫn được cảnh báo theo R-11 (SRC-13#L42); bản phát hành vào "live, kiểm lỗi" (X-04, X-13), hộp thư vận hành nhận cảnh báo, và Operator chạy lại kiểm (X-12) hoặc rollback (X-10); mọi lỗi kiểm scope khác (scope khác Gmail, hoặc kiểm theo lịch và khi cần) chỉ cảnh báo, không đổi trạng thái bản phát hành | SRC-1#L314, SRC-1#L349, SRC-1#L369, BRIEF-1/K-05, SRC-10#L50, SRC-10#L53, SRC-11#L39, SRC-11#L42, SRC-13#L42, SRC-13#L46 |
| R-07 | Bản ghi riêng của app được sao lưu tự động, giữ ít nhất 30 ngày, tách khỏi kho dữ liệu đang chạy; khôi phục mất tối đa 24 giờ thay đổi và xong trong 4 giờ; khôi phục toàn bộ vào staging được diễn tập ít nhất mỗi quý và có ghi nhận; quyền của backend không xóa được bản sao lưu; khôi phục từ bản sao lưu không khôi phục nhật ký audit: nhật ký audit hiện có giữ nguyên, và mỗi lần khôi phục ghi đúng một bản ghi audit; mỗi lần khôi phục xóa toàn bộ phiên đăng nhập và mọi người đăng nhập lại, vì mật khẩu, vai trò và trạng thái quay về bản sao lưu, giữ phiên cũ sẽ giữ quyền đã bị thu hồi; khôi phục không chạm nhật ký audit, lịch sử bảo mật (SPEC-1/R-15) và trạng thái phát hành (S-01 tới S-08) | SRC-1#L350, SRC-1#L97, SRC-10#L51, SRC-10#L53, SRC-21#L20, SRC-21#L24 |
| R-08 | Giới hạn kích thước (đính kèm mỗi thư, file Drive, tệp tải tạm mỗi alias, quota Drive mỗi alias) cấu hình được, 1 MB = 1 048 576 byte, và UI và backend đọc cùng một cài đặt; file lớn hơn giới hạn bị từ chối với thông báo rõ trước khi tải byte nào, file bằng giới hạn được nhận; file lớn đi theo từng phần, tải thẳng lên Google kiểu resumable hoặc qua link tải ngắn hạn, không bao giờ trong một request qua backend; ở staging một đính kèm 25 MB gửi và tải về nguyên vẹn qua web app thật | SRC-1#L351, SRC-1#L487, SRC-7#L35, SRC-7#L45 |
| R-09 | Ở ba lần số người dùng lúc ra mắt (3 × 60 alias = 180 alias), đăng nhập, danh sách Inbox, mở thư, lịch tuần và danh sách thư mục Drive đạt N-08 trên một máy chủ cho mỗi môi trường (T-01), không tự co giãn (SRC-17#L23 thay phần "tự co giãn" của SRC-1#L333 bằng một máy chủ cố định cho mỗi môi trường; các mục tiêu còn lại của SRC-1#L333 giữ nguyên); cảnh báo CPU và bộ nhớ của máy chủ thuộc R-24; đo bằng load test ở staging và bằng số liệu production trong bất kỳ 7 ngày nào, trừ thời gian Google gặp sự cố; Inbox và mở thư còn phải đạt mục tiêu chặt hơn của SPEC-3/N-01 và SPEC-3/N-02 ở hub có 30 alias; request lặp lại cho cùng hub dùng lại token Google còn hạn | SRC-1#L333, SRC-1#L366, SRC-4#L18, SRC-4#L20, SRC-4#L21, BRIEF-1/G-05, SRC-15#L37, SRC-17#L23, SRC-17#L28 |
| R-10 | Đăng nhập, mail, lịch và Drive mỗi chức năng đạt độ sẵn sàng N-05 mỗi tháng, đo bằng monitor bên ngoài; monitor cảnh báo vận hành trong thời gian của N-06 khi app ngừng phản hồi; bảo trì có kế hoạch là quy trình vận hành (không có chức năng xếp lịch trong app): được báo trước ít nhất 24 giờ bằng thông báo tới mọi alias theo SPEC-2/R-17, và toàn bộ thời gian bảo trì nằm ngoài 08:00–18:00 giờ Việt Nam các ngày làm việc (được bắt đầu từ 18:00 và phải kết thúc trước hoặc đúng 08:00); ngày làm việc là thứ Hai đến thứ Sáu, trừ ngày lễ Việt Nam; thời gian bảo trì có kế hoạch không được trừ khi tính độ sẵn sàng N-05; ngày lễ Việt Nam gồm ngày nghỉ bù và các ngày nghỉ Tết, theo lịch nghỉ chính thức nhà nước công bố hằng năm | SRC-1#L352, SRC-1#L123, SRC-7#L41, SRC-7#L42, SRC-7#L45, SRC-8#L73, SRC-8#L74, SRC-8#L80 |
| R-11 | Sự cố ở một hub hoặc một tài khoản chỉ ảnh hưởng người liên quan: họ thấy thông báo rõ, vận hành nhận cảnh báo trong N-12 tính từ request đầu tiên gặp sự cố, và lỗi khi gửi cảnh báo không bao giờ làm hỏng request của người dùng mà được ghi log; tài khoản không có hub dùng được thấy thông báo của SPEC-1/R-08; một sự cố kéo dài tạo một cảnh báo khi sự cố bắt đầu, nhắc lại mỗi giờ khi sự cố còn, và một cảnh báo khi sự cố hết, không cảnh báo theo từng request hay từng lượt health check; người dùng của hub đang sự cố, kể cả hub bị đánh dấu "không truy cập được" theo R-12, thấy thông báo "Hộp thư tạm thời không truy cập được, đội vận hành đã được báo. Mã tham chiếu: <ID>"; câu "chưa thiết lập đúng, liên hệ admin" của SPEC-1/R-08 chỉ dùng cho alias không có hub; cảnh báo cho hub bị đánh dấu gửi theo sự cố của hub, không theo từng alias | SRC-1#L353, SRC-8#L75, SRC-8#L76, SRC-8#L80, SRC-12#L30, SRC-12#L43 |
| R-12 | Health check chỉ đọc chạy theo lịch ở mỗi môi trường với chu kỳ N-07: với mỗi hub enabled đọc mail, liệt kê lịch và file Drive; hub disabled không được kiểm; kiểm quyền directory, backend phản hồi, cấu hình đủ và kho dữ liệu kết nối được; không tạo, sửa hay xóa gì; hub mới thêm được kiểm từ lượt kế tiếp; lượt kiểm tự động kiểm mọi hub enabled ít nhất mỗi 15 phút, dấu "không truy cập được" chỉ được đặt cho hub khi lỗi làm hub không đọc hoặc gửi được mail: mạo danh hub thất bại, hub không tồn tại, hoặc lỗi Gmail API ở 2 lượt kiểm liên tiếp; lỗi Calendar hay Drive và lỗi tạm chỉ ở một lượt không đặt dấu (vẫn cảnh báo); lượt kiểm kế tiếp đạt thì gỡ dấu, trong đó một lượt tính là đạt khi mạo danh hub và Gmail API cùng đạt, lỗi Calendar hay Drive không ảnh hưởng dấu; health check chạy tay của SPEC-2/R-16 theo đúng điều kiện đặt và gỡ dấu này, và lượt chạy tay cùng lượt tự động cùng tính vào "2 lượt kiểm liên tiếp"; sự cố phải được health check phát hiện trong 15 phút tính từ lúc sự cố bắt đầu; cảnh báo cho sự cố phát hiện được theo R-11 (bắt đầu, nhắc mỗi giờ, kết thúc), nêu tên hub và bước kiểm, không cảnh báo theo từng lượt kiểm; Operator gửi được cảnh báo thử theo yêu cầu để chứng minh cảnh báo tới nơi | SRC-1#L370, SRC-10#L49, SRC-10#L53, SRC-11#L21, SRC-11#L42, SRC-12#L31, SRC-12#L43, SRC-13#L22, SRC-13#L46 |
| R-13 | App chỉ phục vụ qua HTTPS, request HTTP được chuyển sang HTTPS, phản hồi có HSTS; backend chỉ nhận gọi từ trình duyệt của website khác nếu đó là địa chỉ web của chính môi trường, và mọi luồng của app chạy được với cài đặt đó | SRC-1#L323 |
| R-14 | Yêu cầu đọc, sửa, chia sẻ hay xóa bất kỳ đối tượng nào alias không sở hữu (thư, hội thoại, lịch, sự kiện, file, thư mục, tài liệu, mục chia sẻ, tệp tạm), dù cùng hub hay khác hub, và yêu cầu với id sai định dạng, trả 404 với cùng status và body như đối tượng không tồn tại, không bao giờ 403; thư mục gốc Drive của hub và mọi đối tượng cấp hub trả 404 cho mọi alias; bộ kiểm cô lập tự động phủ mọi loại đối tượng đã phát hành chạy trước mỗi lần phát hành | SRC-1#L318, BRIEF-1/K-09 |
| R-15 | Web app hiển thị mọi nội dung từ server hoặc từ email (thân thư, tiêu đề, tên file, tên sự kiện, tên hiển thị, trường của khu admin) dạng văn bản thuần hoặc qua sanitizer chỉ giữ thẻ được phép; mọi địa chỉ link và ảnh chỉ được nhận khi dùng http, https (hoặc mailto cho email); token phiên nằm ngoài tầm của script trang | SRC-1#L324 |
| R-16 | Mỗi danh tính chỉ giữ quyền cần cho việc của nó: backend chỉ tới kho dữ liệu, kho tạm, bí mật và log của môi trường mình; pipeline chỉ giữ thứ cần để triển khai; người vận hành dùng tài khoản cá nhân có xác thực nhiều lớp, không key truy cập lâu dài; người nghỉ việc mất quyền khi bàn giao; quyền được review và ghi nhận mỗi lần bàn giao và ít nhất mỗi 6 tháng | SRC-1#L325 |
| R-17 | Mọi lỗi được ghi log có cấu trúc với route, kết quả, thời gian xử lý và reference ID; người dùng chỉ nhận thông báo lỗi chuẩn kèm reference ID, không stack trace, đường dẫn nội bộ hay lỗi thô của Google; body sai định dạng trả 400 và body lớn hơn giới hạn request trong cấu hình trả 413 theo thông báo chuẩn; log không chứa mật khẩu, token, bí mật hay nội dung mail, tài liệu, file; log giữ trong thời gian N-09, cấu hình được | SRC-1#L326, SRC-1#L102 |
| R-18 | Thay đổi feature switch tạo đúng một bản ghi audit chỉ thêm như các sự kiện của SPEC-1/R-19 và SPEC-2/R-23; admin xem và lọc theo tài khoản và theo ngày (ngày theo múi giờ công ty) nhưng không sửa hay xóa được; bản ghi bị xóa khi tròn một năm (T-10, N-10), chậm nhất 24 giờ sau lúc tròn một năm vì lượt dọn chạy mỗi ngày; actor của bản ghi là người commit thay đổi cấu hình | SRC-1#L327, SRC-1#L101, SRC-7#L43, SRC-7#L45, SRC-8#L77, SRC-8#L78, SRC-8#L80 |
| R-19 | Tiếng Việt có dấu được xử lý đúng từ đầu tới cuối (UTF-8) trong tên, tiêu đề, nội dung, tên file và tên sự kiện; header mail gửi đi và tên đính kèm được mã hóa theo RFC 2047 và RFC 2231, và file có dấu tải về giữ nguyên tên; mọi thời gian lịch tạo và hiển thị theo múi giờ công ty, không theo múi giờ mặc định của hub | SRC-1#L246, SRC-1#L101 |
| R-20 | Web app chạy trên bản lớn hiện tại và trước đó của Chrome, Edge, Safari và Firefox trên máy tính, và Safari, Chrome trên điện thoại màn hình từ 360 px, không cần plugin; UI test tự động của các luồng chính (đăng nhập, đọc và gửi mail, lịch, tải lên Drive, quản lý alias của admin; lịch và Drive từ pha có chúng) chạy trên Chromium, WebKit và Firefox trước mỗi lần phát hành; ở bề rộng 375 px các luồng chính không cuộn ngang | SRC-1#L247, SRC-6#L24 |
| R-21 | Unit test chạy tự động ở mỗi lần push từ bản clone mới; test lỗi chặn merge và phát hành; có regression test cho từ chối sai mật khẩu, 404 giữa các alias, tách vai trò, và đổi một trường tài khoản không đổi trường khác | SRC-1#L371, SRC-1#L103 |
| R-22 | Smoke test ở staging chạy với dịch vụ Google thật: chỉ tạo dữ liệu tạm có dấu test, chỉ gửi tới alias test trên hub test và không thư nào tới hộp thư ngoài hub test, xác nhận mỗi thay đổi bằng đọc lại từ Google, dọn dữ liệu kể cả khi một bước lỗi; bước nào báo thành công mà không đọc lại được, hoặc bước dọn dữ liệu lỗi, thì cả lượt chạy lỗi | SRC-1#L372 |
| R-23 | Công tắc tắt việc dùng mail mời làm bằng chứng (BRIEF-1/C-53) là một cài đặt trong cấu hình; Operator tắt hoặc bật nó bằng một lệnh vận hành chạy một bước bằng tài khoản cá nhân có xác thực nhiều lớp; lệnh không đi qua pipeline của R-04 và không bị khóa phát hành của R-02 chặn, kể cả khi đang có lần phát hành chạy, và lần phát hành đó không bị ảnh hưởng; mỗi lần tắt hay bật ghi đúng một bản ghi audit có actor là danh tính cá nhân của Operator chạy lệnh; app không có vai trò Operator và không có màn hình vận hành; phát hành, rollback và khôi phục từ sao lưu không ghi đè giá trị công tắc, chỉ lệnh này đổi được nó | BRIEF-1/C-53, SRC-1#L325, SRC-1#L362, SRC-11#L40, SRC-11#L42, SRC-13#L21, SRC-13#L44, SRC-13#L46 |
| R-24 | Máy chủ của mỗi môi trường, production và staging (T-01), được đo CPU và bộ nhớ mỗi 1 phút; hộp thư vận hành (T-07) nhận cảnh báo khi một chỉ số trên 70 %, mỗi chỉ số một chuỗi cảnh báo độc lập (CPU và bộ nhớ cùng trên 70 % thì có hai chuỗi, mỗi chuỗi một cảnh báo bắt đầu, nhắc lại và kết thúc riêng) (SRC-19#L20, SRC-19#L21, SRC-19#L23); bắt đầu: 5 lần đo liên tiếp của chỉ số đều trên 70 % (đúng 70 % không phải trên 70 %); một lần đo không trên 70 % hoặc một lần đo thiếu làm chuỗi 5 lần đo đứt, đếm lại từ đầu; cảnh báo bắt đầu được gửi trong tối đa 5 phút sau lần đo thứ 5, cùng mức 5 phút của N-06, không có "hoặc sớm hơn" (SRC-19#L17, SRC-19#L18, SRC-19#L23); nhắc lại mỗi giờ khi chuỗi còn (SRC-19#L20); kết thúc: 5 lần đo liên tiếp của chỉ số đều không trên 70 % thì gửi một cảnh báo hết và chuỗi đóng; trong khi chuỗi còn, một lần đo trên 70 % làm đếm 5 lần đo không trên 70 % bắt đầu lại, vì vậy dao động quanh 70 % không gửi thêm thư bắt đầu hay hết (SRC-19#L19, SRC-19#L23); tiêu đề thư nêu tên chỉ số và tên môi trường (SRC-19#L20); không cảnh báo theo từng lần đo; cách gộp bắt đầu, nhắc mỗi giờ, hết theo R-11, riêng N-12 và thông báo cho người dùng của R-11 không áp dụng cho cảnh báo tài nguyên vì không request hay người dùng nào gặp sự cố; cảnh báo ở staging gửi tới hộp thư vận hành của staging (SRC-19#L21, SRC-1#L366); R-24 tách khỏi R-09 và thay câu "liên tục trong 5 phút liên tiếp" của bản 0.1.1 (SRC-18#L23) bằng 5 lần đo liên tiếp cách nhau 1 phút | SRC-1#L353, SRC-1#L366, SRC-17#L23, SRC-17#L28, SRC-18#L23, SRC-18#L24, SRC-18#L27, SRC-19#L17, SRC-19#L18, SRC-19#L19, SRC-19#L20, SRC-19#L21, SRC-19#L23 |

<!-- decision: R-02 -->
| C: mọi bước staging đạt | C: mọi bước triển khai production đạt | C: kiểm live đạt | A: trạng thái bản phát hành | A: cảnh báo vận hành | A: rollback tự động |
| --- | --- | --- | --- | --- | --- |
| Y | Y | Y | live | không | không |
| Y | Y | N | live, kiểm lỗi | có | không |
| Y | N | - | failed | có | không |
| N | - | - | failed | có | không |

<!-- decision: R-04 -->
| C: thiếu cài đặt bắt buộc | C: feature switch được đặt | A: app khởi động | A: tính năng |
| --- | --- | --- | --- |
| Y | - | không, phát hành lỗi và báo tên cài đặt | không áp dụng |
| N | Y | có | theo giá trị đã đặt |
| N | N | có | tắt |

<!-- decision: R-11 -->
| C: request thuộc hub hoặc tài khoản đang có sự cố | C: gửi cảnh báo thành công | A: người dùng nhận | A: vận hành |
| --- | --- | --- | --- |
| Y | Y | thông báo rõ | nhận cảnh báo |
| Y | N | thông báo rõ | lỗi gửi cảnh báo được ghi log |
| N | - | phản hồi bình thường | không có cảnh báo |

<!-- decision: R-14 -->
| C: id đúng định dạng | C: đối tượng tồn tại | C: đối tượng thuộc alias đang đăng nhập | A: phản hồi |
| --- | --- | --- | --- |
| N | - | - | 404 giống đối tượng không tồn tại |
| Y | N | - | 404 |
| Y | Y | N | 404 giống đối tượng không tồn tại |
| Y | Y | Y | thực hiện yêu cầu |

## 6. Permissions

<!-- Columns after Action are actors: BRIEF-n/A-nn. Cells: Y, N, or a rule code (R-nn) meaning "allowed when that rule holds". -->

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin | BRIEF-1/A-05 Operator |
| --- | --- | --- | --- | --- |
| P-01 | Xem và lọc nhật ký audit | N | Y | N |
| P-02 | Sửa hoặc xóa bản ghi audit | N | N | N |
| P-03 | Gửi cảnh báo thử của health check | N | N | R-12 |
| P-04 | Rollback production | N | N | R-03 |
| P-05 | Khôi phục bản ghi riêng của app từ bản sao lưu | N | N | R-07 |
| P-06 | Đổi cài đặt hoặc feature switch | N | N | R-04 |
| P-07 | Chạy lại kiểm live cho bản ở "live, kiểm lỗi" | N | N | R-02 |
| P-08 | Tắt hoặc bật công tắc bằng chứng mời mail bằng lệnh vận hành (ngoài app) | N | N | R-23 |

## 7. Flows

### F-01 Phát hành

1. Pipeline kiểm cấu hình rồi build một artifact (S-01) và triển khai lên staging (R-02); thiếu địa chỉ hộp thư vận hành thì pipeline từ chối chạy ngay ở bước kiểm cấu hình, lỗi hiện trên pipeline, không build (R-02).
2. Quét bí mật, unit test, UI test và smoke test chạy ở staging (R-05, R-21, R-20, R-22); mọi bước đạt thì bản phát hành qua staging (X-01).
3. Lỗi: một bước staging lỗi thì pipeline dừng ngay, các bước sau không chạy, bản phát hành failed và hộp thư vận hành nhận cảnh báo (X-02, R-02).
4. Lỗi: bắt đầu lần phát hành khác khi lần này chưa kết thúc thì lần mới bị từ chối (R-02).
5. Cùng artifact được đưa lên production với toàn bộ cấu hình của môi trường (R-02, R-04).
6. Lỗi: một bước triển khai production lỗi, kể cả thiếu cài đặt bắt buộc, thì bản phát hành failed, phát hành lỗi và báo tên cài đặt (R-04, X-09).
7. Kiểm live gồm kiểm scope Gmail sau phát hành (R-02, R-06); đạt thì bản phát hành live (X-03) và bản live trước đó thành replaced (X-07).
8. Lỗi: kiểm live lỗi thì bản ở "live, kiểm lỗi", pipeline dừng và cảnh báo, không tự rollback (X-04, R-02); bản live trước vẫn ở live và là đích rollback; Operator rollback theo F-02 hoặc chạy lại kiểm live (P-07): đạt thì bản sang live (X-12) và bản live trước thành replaced (X-07), lỗi thì vẫn ở "live, kiểm lỗi" (X-13).
9. Kiểm các scope Google khác Gmail chạy sau phát hành; lỗi thì cảnh báo nêu tên scope, trạng thái bản phát hành không đổi (R-06); kiểm scope Gmail lỗi thì đi theo bước 8 (R-06).

### F-02 Rollback

1. Operator chạy rollback một bước (R-03, P-04).
2. Bản đang live (live hoặc live, kiểm lỗi) thành rolled back (X-05, X-10) và bản trước (T-11) trở lại live (X-06, hoặc giữ live nếu nó chưa thành replaced).
3. Kiểm version live bằng version trước lần phát hành, trong thời gian của N-01 (R-03).
4. Lỗi: bản failed, rolled back, bản chưa từng live hay bản replaced không phải bản trước không là đích rollback được; bản phát hành đầu tiên không rollback được (lưới trạng thái, R-03).

### F-03 Khôi phục dữ liệu

1. Operator chọn một bản sao lưu trong 30 ngày gần nhất (R-07, P-05).
2. Khôi phục bản ghi riêng của app trừ nhật ký audit trong thời gian của N-04; nhật ký audit hiện có giữ nguyên và một bản ghi audit cho lần khôi phục được ghi; mọi phiên đăng nhập bị xóa; lịch sử bảo mật và trạng thái phát hành không bị chạm (R-07).
3. Chạy báo cáo đối soát hub (SPEC-2/R-14) để thấy chênh lệch giữa app và Google phát sinh sau thời điểm sao lưu.
4. Lỗi: backend thử xóa bản sao lưu thì bị từ chối (R-07).

### F-04 Health check theo lịch

1. Mỗi chu kỳ N-07, health check đọc từng hub enabled và các thành phần dùng chung (R-12).
2. Lượt chạy không tạo, sửa hay xóa gì (R-12).
3. Lỗi: một bước kiểm lỗi thì sự cố được phát hiện trong 15 phút và hộp thư vận hành nhận cảnh báo nêu tên hub và bước kiểm theo cách gộp của R-11 (R-12, R-11).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | Môi trường staging và production đã dựng | liệt kê kho dữ liệu, kho file, bí mật và hộp thư hub mà staging dùng | không mục nào trùng với một mục production dùng | R-01 |
| AC-02 | Bản phát hành "2026.11.01-1" ở built, chưa chạy staging | thử đưa nó lên production | bị từ chối và bản phát hành vẫn ở built | R-01, R-02 |
| AC-03 | Smoke test chạy hết mọi bước ở staging | lượt chạy kết thúc | không thư nào được giao tới một hộp thư ngoài hub test, kể cả hộp thư production và địa chỉ ngoài công ty | R-01, R-22 |
| AC-04 | Bản "2026.10.30-1" đang live; bản "2026.11.01-1" đạt mọi bước ở staging | đưa "2026.11.01-1" lên production và kiểm live đạt | version live báo "2026.11.01-1", bản đó ở live và "2026.10.30-1" ở replaced | R-02, X-01, X-03, X-07, F-01 |
| AC-05 | Pipeline có 5 bước staging, bước 2 lỗi | pipeline chạy | bước 3 tới 5 không chạy, bản phát hành ở failed và hộp thư vận hành nhận một cảnh báo | R-02, X-02, F-01 |
| AC-06 | Bản đã qua staging; trên production một route được bảo vệ trả 200 khi gọi không đăng nhập | bước kiểm live chạy | bản phát hành ở "live, kiểm lỗi", pipeline dừng và hộp thư vận hành nhận cảnh báo | R-02, X-04, F-01 |
| AC-07 | Bản đã qua staging; web app production gọi backend của staging | bước kiểm live chạy | bản phát hành ở "live, kiểm lỗi" | R-02, X-04 |
| AC-08 | Bản phát hành failed ở bước triển khai production | thử đưa nó lên production lần nữa | bị từ chối, version live không đổi | R-02, X-09 |
| AC-09 | v2 live từ 09:00, v1 là bản lên live ngay trước và ở replaced | Operator rollback lúc 10:00 | lúc 10:15:00 hoặc sớm hơn version live là v1, v1 ở live và v2 ở rolled back | R-03, X-05, X-06, F-02, N-01, P-04 |
| AC-10 | Một lần rollback production bắt đầu lúc 10:00 | version live đổi lúc 10:15:01 | lần rollback được ghi là không đạt N-01 | R-03, N-01 |
| AC-11 | v2 đổi định dạng dữ liệu khi lên live | rollback về v1 | v1 đọc được dữ liệu hiện có, đăng nhập và mở Inbox không lỗi | R-03 |
| AC-12 | Cấu hình production thiếu cài đặt bắt buộc "địa chỉ hộp thư vận hành" | bắt đầu một lần phát hành | pipeline từ chối chạy ở bước kiểm cấu hình, lỗi trên pipeline nêu tên "địa chỉ hộp thư vận hành", không artifact nào được build, không cảnh báo nào được gửi và version live không đổi | R-02, R-04, F-01 |
| AC-13 | Cấu hình không đặt feature switch "tìm kiếm mail" | app khởi động | app chạy và tính năng tìm kiếm mail tắt | R-04 |
| AC-14 | Một cài đặt bị sửa tay trong console hosting khác giá trị trong version control | phát hành lần kế | giá trị trong version control được áp dụng lại | R-04 |
| AC-15 | Một commit mới chứa một khóa riêng | thay đổi được push | bước quét bí mật báo phát hiện, bước đó lỗi và pipeline dừng | R-05, R-02 |
| AC-16 | Khóa ký đang dùng là K1 | vận hành cập nhật kho bí mật sang K2 và khởi động lại, không đổi code | app dùng K2 | R-05 |
| AC-17 | Một workload khác trong cùng tài khoản hosting | xin token Google bằng danh tính của backend | bị từ chối | R-06 |
| AC-18 | Scope Gmail bị gỡ khỏi delegation lúc 10:00, chu kỳ giám sát 15 phút | bước kiểm scope chạy | kết quả lỗi cho scope Gmail ở từng hub kèm nguyên nhân "scope chưa ủy quyền", không dùng token trong cache, và cảnh báo nêu "Gmail" tới hộp thư vận hành lúc 10:15:00 hoặc sớm hơn | R-06 |
| AC-19 | Một tài khoản nhân viên không phải hub bị khóa | alias trên mọi hub đăng nhập và mở Inbox | mọi hub vẫn hoạt động | R-06 |
| AC-20 | Dữ liệu bị mất lúc 15:00 ngày 10/12/2026 | Operator khôi phục từ bản sao lưu mới nhất | dữ liệu về trạng thái không sớm hơn 15:00 ngày 09/12/2026 | R-07, F-03, N-03, P-05 |
| AC-21 | Bản sao lưu tạo 30 ngày trước | khôi phục vào staging | khôi phục thành công | R-07, N-02 |
| AC-22 | Backend dùng quyền của chính nó | thử xóa một bản sao lưu | bị từ chối, bản sao lưu còn nguyên | R-07, F-03 |
| AC-23 | Giới hạn file Drive mặc định 256 MB | tải lên file 268 435 456 byte qua web app thật ở staging | file lên Google nguyên vẹn từng byte | R-08, N-11 |
| AC-24 | Giới hạn file Drive mặc định 256 MB | chọn file 268 435 457 byte | bị từ chối với thông báo rõ và không byte nào được tải lên | R-08, N-11 |
| AC-25 | Giới hạn đính kèm đổi từ 25 MB sang 20 MB trong cấu hình, không đổi code | alias đính kèm tệp 20 971 521 byte, rồi tệp 20 971 520 byte | UI hiện giới hạn 20 MB; tệp thứ nhất bị từ chối, tệp thứ hai được nhận | R-08, R-04 |
| AC-26 | Load test ở staging với 180 alias | đo đăng nhập, Inbox, mở thư, lịch tuần, thư mục Drive | p95 mỗi thao tác ≤ 2 s trên một máy chủ và không có chỉnh năng lực bằng tay | R-09, N-08 |
| AC-27 | Token Google của hub H1 còn hạn | hai request liên tiếp cho H1 | chỉ một lần lấy token mới từ Google | R-09 |
| AC-28 | App ngừng phản hồi lúc 09:00:00 | monitor bên ngoài phát hiện | hộp thư vận hành nhận cảnh báo lúc 09:05:00 hoặc sớm hơn | R-10, N-06 |
| AC-29 | Tháng có 30 ngày (43 200 phút), mail gián đoạn 216 phút | báo cáo tháng | độ sẵn sàng của mail 99,5 %, đạt N-05 | R-10, N-05 |
| AC-30 | Tháng có 30 ngày (43 200 phút), mail chạy đủ nhưng đăng nhập gián đoạn 217 phút | báo cáo tháng | độ sẵn sàng của đăng nhập dưới 99,5 %, không đạt N-05 dù mail đạt | R-10, N-05 |
| AC-31 | Một lần bảo trì có kế hoạch 10:00–11:00 thứ Ba | đối chiếu với R-10 trong checklist vận hành | lần bảo trì vi phạm R-10 vì nằm trong 08:00–18:00 ngày làm việc | R-10 |
| AC-32 | Hub H2 bị làm hỏng ở staging (hộp thư bị khóa) | alias trên H1 đăng nhập và mở Inbox | alias trên H1 đăng nhập và mở Inbox không lỗi | R-11 |
| AC-33 | Hub H2 bị hỏng, việc gửi cảnh báo bị làm lỗi | alias trên H2 mở Inbox | alias nhận thông báo rõ, request không lỗi 500, và lỗi gửi cảnh báo có trong log | R-11 |
| AC-34 | Hub H3 được thêm vào danh sách hub lúc 10:02 | lượt health check kế tiếp chạy | H3 được kiểm mà không cần thay đổi nào khác | R-12, F-04 |
| AC-35 | Health check chạy một lượt | lượt chạy kết thúc | không thư, sự kiện, file hay bản ghi nào được tạo, sửa hay xóa | R-12, F-04 |
| AC-36 | Chu kỳ health check 15 phút; bước đọc lịch của hub H1 bắt đầu lỗi lúc 10:00:00 | các lượt health check chạy | một lượt kiểm phát hiện lỗi lúc 10:15:00 hoặc sớm hơn, và hộp thư vận hành nhận cảnh báo bắt đầu sự cố nêu "H1" và bước "đọc lịch" theo R-11 | R-12, R-11, N-07, F-04 |
| AC-37 | Operator | gửi cảnh báo thử | hộp thư vận hành nhận cảnh báo thử | R-12, P-03 |
| AC-38 | Một phiên alias và một phiên admin trong app | tìm cách gửi cảnh báo thử, rollback, khôi phục bản sao lưu hay đổi feature switch qua app | bị từ chối: app không có chức năng nào làm được các việc đó, kể cả đổi công tắc bằng chứng mời mail; app không có màn hình vận hành nào | P-03, P-04, P-05, P-06, P-08, R-23 |
| AC-39 | App production | gửi request HTTP | được chuyển sang HTTPS và phản hồi có header HSTS | R-13 |
| AC-40 | Origin "https://evil.example" không phải địa chỉ của môi trường | gửi preflight tới backend | phản hồi không có allow-origin | R-13 |
| AC-41 | Alias A và alias B cùng hub; F là file của B | A yêu cầu đọc F theo id | 404 với cùng status và body như một id không tồn tại | R-14 |
| AC-42 | Alias A | yêu cầu thư mục gốc Drive của hub | 404 | R-14 |
| AC-43 | Một thư có tiêu đề chứa thẻ script, với đối chứng dương cho thấy tiêu đề hiện trên trang | alias mở Inbox | tiêu đề hiện dạng chữ và không script nào chạy | R-15 |
| AC-44 | Một thư có link "javascript:alert(1)" | alias mở thư | link không bấm được | R-15 |
| AC-45 | Backend production | thử đọc kho dữ liệu của staging | bị từ chối | R-16 |
| AC-46 | Danh sách danh tính có quyền trên hạ tầng | kiểm danh sách | không có key truy cập lâu dài nào của một cá nhân, và phát hành chạy không cần thông tin đăng nhập cá nhân | R-16 |
| AC-47 | Một request có body JSON sai định dạng | gửi tới backend | 400 với thông báo chuẩn có reference ID, không stack trace | R-17 |
| AC-48 | Giới hạn body request trong cấu hình là 1 MB | gửi body 1 048 577 byte | 413 với thông báo chuẩn có reference ID | R-17 |
| AC-49 | Một lỗi bất ngờ xảy ra ở route mở thư | người dùng nhận thông báo lỗi | reference ID trong thông báo khớp đúng một dòng log có tên route | R-17 |
| AC-50 | Smoke test vừa chạy hết mọi bước | quét toàn bộ log | không có mật khẩu, token, bí mật hay nội dung thư nào | R-17 |
| AC-51 | Feature switch "tìm kiếm mail" được đổi trong cấu hình và phát hành | phát hành xong | có đúng một bản ghi audit mới có target "tìm kiếm mail", thời điểm, nguồn và kết quả | R-18 |
| AC-52 | Admin đã đăng nhập, có một bản ghi audit | sửa hoặc xóa bản ghi đó | bị từ chối, bản ghi không đổi | R-18, P-02 |
| AC-53 | Alias đã đăng nhập | mở nhật ký audit | bị từ chối | P-01 |
| AC-54 | Bản ghi audit tạo lúc 10:00 ngày 01/03/2027 | lượt dọn audit chạy lúc 10:00 ngày 29/02/2028 (365 ngày sau) | bản ghi vẫn còn vì chưa tròn một năm | R-18, N-10 |
| AC-55 | Tên hiển thị "Nguyễn Thị Ánh", tiêu đề "Báo cáo tháng 9" | gửi thư rồi đọc lại trong app và trong Gmail | tên và tiêu đề không đổi | R-19 |
| AC-56 | Hub H1 có múi giờ mặc định UTC, hub H2 đặt giờ Việt Nam | tạo sự kiện 09:00 giờ Việt Nam trên mỗi hub | cả hai sự kiện hiện 09:00 | R-19 |
| AC-57 | Bản phát hành mới của pha Accounts và Mail | UI test đăng nhập, đọc và gửi mail, quản lý alias của admin chạy trên Chromium, WebKit và Firefox, và ở bề rộng 360 px và 375 px | mọi luồng hoàn tất trên cả ba engine và không màn hình nào cuộn ngang ở 375 px | R-20 |
| AC-106 | Bản phát hành mới của pha có Calendar và Drive | UI test chạy trước phát hành | bộ UI test gồm thêm luồng lịch và tải lên Drive, chạy trên Chromium, WebKit và Firefox, và mọi luồng hoàn tất | R-20 |
| AC-107 | Bản phát hành mới | chạy web app trên bản lớn hiện tại và bản lớn trước đó của Chrome, Edge, Safari, Firefox trên máy tính, và Safari, Chrome trên điện thoại màn hình 360 px | đăng nhập, đọc và gửi mail hoàn tất trên mỗi trình duyệt, không cần plugin | R-20 |
| AC-58 | Một unit test lỗi | push thay đổi | merge và phát hành bị chặn | R-21 |
| AC-59 | Bản clone mới của repo, không file nào chép tay | bộ test chạy | bộ test chạy được, gồm các regression test sai mật khẩu, 404 giữa alias, tách vai trò và đổi một trường | R-21 |
| AC-60 | Smoke test lỗi ở bước 3 trên 6 | lượt chạy kết thúc | không còn đối tượng nào có dấu test | R-22 |
| AC-61 | Một bước smoke test báo thành công nhưng đọc lại từ Google không thấy thay đổi | lượt chạy kết thúc | cả lượt chạy bị đánh là lỗi | R-22 |
| AC-63 | v3 live, v2 là bản lên live ngay trước, v1 cũ hơn v2 | Operator rollback về v1 | bị từ chối, version live vẫn là v3 | R-03, F-02 |
| AC-64 | Bản vừa lên production, kiểm live lỗi | pipeline chạy xong | pipeline dừng với kết quả lỗi, hộp thư vận hành nhận cảnh báo, không rollback tự động nào chạy, version live vẫn là bản mới và bản đó ở "live, kiểm lỗi" | R-02, X-04, F-01 |
| AC-65 | Bảo trì bắt đầu 20:00 thứ Năm, thông báo theo SPEC-2/R-17 gửi lúc 21:00 thứ Tư (23 giờ trước) | đối chiếu với R-10 trong checklist vận hành | lần bảo trì vi phạm R-10 vì báo trước dưới 24 giờ | R-10 |
| AC-66 | Bảo trì bắt đầu 20:00 thứ Năm, thông báo theo SPEC-2/R-17 gửi lúc 20:00 thứ Tư (đúng 24 giờ trước) | đối chiếu với R-10 | lần bảo trì đạt điều kiện báo trước | R-10 |
| AC-67 | Bảo trì 10:00–11:00 thứ Bảy, báo trước 48 giờ | đối chiếu với R-10 | lần bảo trì đạt vì thứ Bảy không là ngày làm việc | R-10 |
| AC-68 | Bảo trì 10:00–11:00 ngày 2/9 (Quốc khánh) rơi vào thứ Tư, báo trước 48 giờ | đối chiếu với R-10 | lần bảo trì đạt vì ngày lễ Việt Nam không là ngày làm việc | R-10 |
| AC-69 | Bản ghi audit tạo lúc 10:00:00 ngày 27/10/2026 | lượt dọn audit chạy lúc 09:59:59 ngày 27/10/2027, rồi lúc 10:00:00 ngày 27/10/2027 | bản ghi còn ở lần thứ nhất và bị xóa ở lần thứ hai (tròn một năm, T-10) | R-18, N-10 |
| AC-70 | Dữ liệu bị mất, Operator bắt đầu khôi phục lúc 15:00 | khôi phục toàn bộ | hoàn tất lúc 19:00 hoặc sớm hơn | R-07, F-03, N-04 |
| AC-71 | Một quý vừa kết thúc | xem ghi nhận vận hành của quý | có ít nhất một lần khôi phục toàn bộ vào staging được ghi nhận, hoàn tất trong 4 giờ | R-07 |
| AC-72 | Số liệu production của 7 ngày liên tiếp, có 2 giờ Google gặp sự cố | tính p95 sau khi bỏ 2 giờ đó | p95 của đăng nhập, Inbox, mở thư, và từ pha có Calendar và Drive cả lịch tuần và danh sách thư mục Drive, mỗi thao tác ≤ 2 s | R-09, N-08 |
| AC-73 | App ngừng phản hồi lúc 09:00:00 | cảnh báo tới hộp thư vận hành lúc 09:05:01 | lần đó được ghi là không đạt N-06 | R-10, N-06 |
| AC-74 | Bảo trì 18:00–20:00 thứ Ba, báo trước 48 giờ; và bảo trì 17:00–19:00 thứ Ba, báo trước 48 giờ | đối chiếu với R-10 | lần thứ nhất đạt; lần thứ hai vi phạm R-10 vì một phần nằm trong 08:00–18:00 | R-10 |
| AC-75 | Alias trên hub H2 gặp sự cố lần đầu lúc 10:00:00 | cảnh báo được gửi | hộp thư vận hành nhận cảnh báo nêu "H2" lúc 10:05:00 hoặc sớm hơn | R-11, N-12 |
| AC-76 | Hub H4 bị disabled | lượt health check chạy | H4 không được kiểm và không có cảnh báo nào về H4 | R-12 |
| AC-77 | Staging có địa chỉ web "https://staging.app" và production "https://app" | gửi preflight tới backend staging từ "https://staging.app", rồi từ "https://app" | lần thứ nhất có allow-origin "https://staging.app" và web app staging chạy đủ luồng đăng nhập và Inbox; lần thứ hai không có allow-origin | R-13 |
| AC-78 | Alias A trên hub H1, alias B trên hub H2; T là hội thoại của B, F là file của B | A gửi yêu cầu sửa, chia sẻ và xóa F và T, và yêu cầu với id "!!!" | mỗi phản hồi là 404 với cùng status và body như id không tồn tại; F và T không đổi | R-14 |
| AC-79 | Thân thư chứa `<img src=x onerror=...>`, tên file và tên hiển thị chứa thẻ script, ảnh có địa chỉ "javascript:..." và "data:...", với đối chứng dương cho thấy mỗi giá trị hiện trên trang | alias mở thư, danh sách file và trang hồ sơ | không handler nào chạy, không phần tử độc nào được tạo, ảnh có địa chỉ không phải http hoặc https không được tải | R-15 |
| AC-80 | Alias đã đăng nhập | script của trang đọc cookie và kho lưu trữ của trình duyệt | không đọc được token phiên | R-15 |
| AC-81 | Backend production | thử đọc kho tạm, bí mật và log của staging | mỗi lần đều bị từ chối | R-16 |
| AC-82 | Một nhân viên vận hành nghỉ việc ngày 01/12/2026, lần review quyền gần nhất ngày 01/06/2026 | xem ghi nhận quyền ngày 02/12/2026 | quyền của nhân viên đã bị gỡ, có bản ghi review lúc bàn giao ngày 01/12/2026, và lần review đó cách lần 01/06/2026 đúng 6 tháng, đạt "ít nhất mỗi 6 tháng" | R-16 |
| AC-83 | Một dòng log tạo lúc 10:00 ngày 01/01/2027, thời gian giữ 90 ngày | xem log lúc 09:59:59 ngày 01/04/2027 (90 ngày trừ 1 giây) | dòng log còn | R-17, N-09 |
| AC-84 | Google trả lỗi "insufficientPermissions" khi mở thư | người dùng nhận thông báo | thông báo là thông báo chuẩn có reference ID, không chứa "insufficientPermissions" | R-17 |
| AC-85 | Bản ghi audit lúc 23:30 UTC ngày 01/11/2026 của alias A (06:30 ngày 02/11/2026 giờ Việt Nam) | admin lọc ngày 02/11/2026, rồi lọc theo tài khoản A | bản ghi xuất hiện ở cả hai lần lọc | R-18, P-01 |
| AC-86 | Bản ghi audit tạo lúc 10:00:00 ngày 29/02/2028 | lượt dọn chạy lúc 09:59:59 ngày 28/02/2029, rồi lúc 10:00:00 ngày 28/02/2029 | bản ghi còn ở lần thứ nhất và bị xóa ở lần thứ hai (tròn một năm là 28/2, T-10) | R-18, N-10 |
| AC-87 | Đính kèm tên "Báo cáo tháng 9.pdf" | gửi thư rồi người nhận tải về, và alias tải lại từ app | cả hai lần tên tệp là "Báo cáo tháng 9.pdf" | R-19 |
| AC-88 | Smoke test ở bước dọn dữ liệu, Google trả lỗi tạm | lượt chạy kết thúc | cả lượt chạy bị đánh là lỗi | R-22 |
| AC-91 | v2 ở "live, kiểm lỗi", v1 là bản trước của v2 và vẫn ở live | Operator rollback | v2 ở rolled back, v1 ở live và version live là v1 trong thời gian của N-01 | R-02, R-03, X-10, F-02, N-01 |
| AC-92 | v1 live; v2 vừa lên production, kiểm live (T-06) đạt, kiểm scope Gmail sau phát hành lỗi ở hub H1 | kiểm scope kết thúc | v2 ở "live, kiểm lỗi", v1 vẫn ở live, hộp thư vận hành nhận cảnh báo nêu "Gmail" và "H1", không rollback tự động | R-06, R-02, X-04, F-01 |
| AC-123 | Bản v2 vừa lên production, kiểm live và kiểm scope Gmail đạt, kiểm scope Calendar lỗi | kiểm scope kết thúc | hộp thư vận hành nhận cảnh báo nêu "Calendar", v2 ở live | R-06, X-03, F-01 |
| AC-124 | v2 ở "live, kiểm lỗi" vì kiểm scope Gmail lỗi; scope Gmail đã được ủy quyền lại | Operator chạy lại kiểm live | kiểm scope Gmail chạy lại với token mới, đạt, và v2 ở live | R-06, R-02, X-12, P-07 |
| AC-125 | Lần phát hành v3 đang chạy staging từ 10:00 | Operator tắt công tắc bằng chứng mời mail lúc 10:05 | công tắc tắt ngay trong một bước, không qua pipeline; lần v3 chạy tiếp không bị ảnh hưởng; có đúng một bản ghi audit mới với actor là Operator đó | R-23, P-08 |
| AC-126 | Công tắc bằng chứng mời mail đang tắt; v2 ở "live, kiểm lỗi" | Operator bật lại công tắc | công tắc bật ngay, không bị khóa phát hành từ chối; có đúng một bản ghi audit mới cho lần bật | R-23, P-08 |
| AC-127 | Alias và admin đã đăng nhập | tìm cách tắt hoặc bật công tắc bằng chứng mời mail | bị từ chối, trạng thái công tắc không đổi và không bản ghi audit nào được tạo | P-08 |
| AC-93 | Staging, alias test trên hub test | gửi một thư có đính kèm 26 214 400 byte qua web app thật, rồi người nhận tải về | tệp tải về giống tệp gửi từng byte | R-08 |
| AC-94 | Dữ liệu được khôi phục từ bản sao lưu lúc 02:00, alias X được tạo trên Google lúc 10:00 | chạy báo cáo đối soát hub sau khi khôi phục | báo cáo liệt kê địa chỉ của X là chênh lệch giữa Google và app | F-03 |
| AC-95 | Mã nguồn của app | quét các giá trị mặc định trong code | không giá trị mặc định nào là một địa chỉ email hay tên người cụ thể | R-04 |
| AC-96 | Lần phát hành v2 đang chạy staging từ 10:00 | bắt đầu lần phát hành v3 lúc 10:05 | lần v3 bị từ chối, lần v2 chạy tiếp; sau khi lần v2 kết thúc, lần v3 được nhận | R-02 |
| AC-97 | v2 failed vì lỗi tạm ở bước triển khai production; v3 rolled back | thử đưa lại v2, rồi v3, lên production bằng chính artifact đó | cả hai lần bị từ chối, version live không đổi; chỉ một bản build mới qua staging mới được đưa lên production | R-02, X-09 |
| AC-98 | v2 đã được rollback về v1 (v1 live, v2 rolled back), v0 là bản lên live ngay trước v1 và ở replaced | Operator rollback lần nữa | bị từ chối, version live vẫn là v1 và v0 vẫn ở replaced | R-03, X-05, X-06, F-02 |
| AC-99 | Tháng có 30 ngày (43 200 phút), mail ngừng 180 phút vì bảo trì có kế hoạch và 37 phút vì sự cố | báo cáo tháng | thời gian gián đoạn tính là 217 phút, độ sẵn sàng của mail dưới 99,5 %, không đạt N-05 | R-10, N-05 |
| AC-100 | Lịch nghỉ chính thức nhà nước công bố có một ngày nghỉ bù rơi vào thứ Hai và một ngày nghỉ Tết rơi vào thứ Năm | bảo trì 10:00–11:00 mỗi ngày đó, báo trước 48 giờ, đối chiếu với R-10 | cả hai lần bảo trì đạt vì hai ngày đó không là ngày làm việc | R-10 |
| AC-101 | Hub H2 gặp sự cố từ 10:00:00 tới 12:30:00, có 500 request và 10 lượt health check gặp sự cố trong thời gian đó | sự cố hết | hộp thư vận hành nhận đúng 4 cảnh báo về H2: một khi bắt đầu (lúc 10:05:00 hoặc sớm hơn), hai lần nhắc lại cách nhau 1 giờ, và một khi hết | R-11, N-12 |
| AC-102 | Hub H2 đang sự cố | alias trên H2 mở Inbox | alias thấy "Hộp thư tạm thời không truy cập được, đội vận hành đã được báo. Mã tham chiếu: " kèm một reference ID khớp một dòng log | R-11, R-17 |
| AC-103 | Operator O1 commit thay đổi feature switch "tìm kiếm mail", pipeline phát hành chạy bằng danh tính của pipeline | phát hành xong | bản ghi audit mới có actor là O1, không phải danh tính pipeline | R-18 |
| AC-104 | Bản ghi audit tạo lúc 10:00 ngày 27/10/2026 | xem nhật ký audit lúc 10:00:01 ngày 28/10/2027 (quá 24 giờ sau lúc tròn một năm) | bản ghi không còn | R-18, N-10 |
| AC-105 | Bản v2 ở "live, kiểm lỗi" lúc 10:00, chưa rollback | bắt đầu lần phát hành v3 lúc 10:05 | lần v3 bị từ chối vì lần phát hành v2 chưa kết thúc; v2 vẫn ở "live, kiểm lỗi" | R-02 |
| AC-128 | Bản v2 ở "live, kiểm lỗi", Operator rollback lúc 10:00 (v2 rolled back) | bắt đầu lần phát hành v3 lúc 10:05 | lần v3 được nhận vì lần phát hành v2 đã kết thúc | R-02 |
| AC-108 | v1 live; v2 lên production lúc 10:00 và kiểm live lỗi | xem trạng thái lúc 10:01 | v2 ở "live, kiểm lỗi", v1 vẫn ở live (chưa replaced) và là bản trước của v2 | R-02, R-03, X-04 |
| AC-109 | v1 live; v2 ở "live, kiểm lỗi" | Operator chạy lại kiểm live và kiểm live đạt | v2 ở live, v1 ở replaced, version live là v2 | R-02, X-12, X-07, P-07 |
| AC-110 | v2 ở "live, kiểm lỗi" | Operator chạy lại kiểm live và kiểm live lại lỗi | v2 vẫn ở "live, kiểm lỗi", không rollback tự động | R-02, X-13, P-07 |
| AC-111 | v1 ở live | Operator chạy lại kiểm live cho v1 | bị từ chối, v1 vẫn ở live | R-02 |
| AC-112 | Alias và admin đã đăng nhập; v2 ở "live, kiểm lỗi" | tìm cách chạy lại kiểm live | bị từ chối | P-07 |
| AC-113 | v1 là bản phát hành đầu tiên, đang live | Operator rollback | bị từ chối, v1 vẫn ở live | R-03, X-05 |
| AC-114 | v1 là bản phát hành đầu tiên, ở "live, kiểm lỗi" | Operator rollback | bị từ chối, v1 vẫn ở "live, kiểm lỗi" | R-03, X-10 |
| AC-115 | v1 replaced, v2 rolled back (rollback v2 về v1), sau đó v3 lên live và qua kiểm live (v1 replaced) | Operator rollback v3 | v3 ở rolled back, v1 ở live vì v2 đã rolled back, bản trước của v3 là v1; version live là v1 | R-03, X-05, X-06, T-11 |
| AC-116 | v1 live, v2 ở "live, kiểm lỗi" | Operator rollback | v2 ở rolled back, v1 vẫn ở live và version live là v1; rollback tiếp ngay sau đó bị từ chối | R-02, R-03, X-10 |
| AC-117 | Pipeline đang chạy lần phát hành, cấu hình có địa chỉ hộp thư vận hành | bước kiểm cấu hình chạy | bước đó đạt và pipeline đi tiếp tới build | R-02 |
| AC-118 | Bước đọc mail của hub H1 lỗi từ 10:00:00 tới 11:30:00, chu kỳ health check 15 phút (6 lượt kiểm gặp lỗi) | sự cố hết | hộp thư vận hành nhận đúng 3 cảnh báo về H1: bắt đầu, một lần nhắc sau 1 giờ, và kết thúc; không cảnh báo riêng cho từng lượt kiểm | R-12, R-11 |
| AC-119 | Backend staging; hub "hub-prod@" chỉ có trong danh sách hub production | backend staging xin token mạo danh "hub-prod@" | bị từ chối và có một dòng log ghi yêu cầu bị từ chối | R-06 |
| AC-120 | Backend production; "nv@" là hộp thư nhân viên không thuộc danh sách hub, không phải quản trị viên directory và không thuộc bốn loại hộp thư của SPEC-2/R-15 | backend xin token mạo danh "nv@" | bị từ chối và ghi log | R-06 |
| AC-121 | Backend production; hộp thư kiểm tra đặt trong cấu hình production | backend xin token mạo danh hộp thư kiểm tra trong luồng của SPEC-2/R-07 | được cấp token | R-06 |
| AC-129 | v1 replaced, v2 live (qua kiểm live) | Operator rollback | v2 ở rolled back, v1 ở live, version live là v1 | R-03, X-05, X-06 |
| AC-130 | v2 đã rollback về v1 (v2 rolled back, v1 live); v3 lên production và ở "live, kiểm lỗi" | Operator rollback | v3 ở rolled back, v1 vẫn ở live và version live là v1 | R-03, X-10, T-11 |
| AC-131 | Hub H1 enabled; bước đọc lịch của H1 lỗi ở một lượt kiểm, và ở hub H2 bước đọc mail lỗi Gmail API ở một lượt rồi đạt ở lượt kế | các lượt health check chạy | không hub nào bị đặt dấu "không truy cập được"; hộp thư vận hành vẫn nhận cảnh báo cho lỗi đọc lịch của H1 | R-12 |
| AC-132 | Hub H2 enabled | bước đọc mail của H2 lỗi Gmail API ở 2 lượt kiểm liên tiếp | H2 bị đặt dấu "không truy cập được"; alias trên H2 mở Inbox thấy "Hộp thư tạm thời không truy cập được, đội vận hành đã được báo. Mã tham chiếu: " kèm reference ID; hộp thư vận hành nhận một cảnh báo bắt đầu sự cố của H2, không một cảnh báo cho mỗi alias | R-12, R-11 |
| AC-133 | Hub H3 enabled | mạo danh H3 thất bại ở một lượt kiểm | H3 bị đặt dấu "không truy cập được" ngay ở lượt đó | R-12 |
| AC-134 | Operator O1 dùng tài khoản cá nhân có xác thực nhiều lớp | O1 chạy lệnh vận hành tắt công tắc bằng chứng mời mail | công tắc tắt trong một bước, không qua pipeline; có đúng một bản ghi audit mới với actor là danh tính cá nhân của O1 | R-23, P-08 |
| AC-135 | Công tắc bằng chứng mời mail đang tắt (đổi bằng lệnh của R-23); cấu hình trong version control và bản sao lưu ghi giá trị bật | lần lượt chạy một lần phát hành, một lần rollback, một lần khôi phục từ sao lưu | công tắc vẫn tắt sau mỗi bước | R-23, R-04, R-03, R-07 |
| AC-136 | v1 replaced; v2 lên live và qua kiểm live; Operator rollback v2 về v1 (v1 live); v3 lên production và ở "live, kiểm lỗi"; Operator rollback v3 về v1 | Operator rollback lần nữa | bị từ chối, version live vẫn là v1 | R-03, X-05, X-10 |
| AC-137 | v1 replaced, v2 ở "live, kiểm lỗi" và Operator rollback v2 về v1 (v1 live); v3 lên live và qua kiểm live | Operator rollback v3 | v3 ở rolled back, v1 ở live; rollback từ "live, kiểm lỗi" không tính là restored | R-03, X-05 |
| AC-138 | v1 live; hub H2 enabled mang dấu "không truy cập được", hub H1 enabled không mang dấu | v2 lên production, kiểm live đạt, kiểm scope Gmail đạt ở H1 và lỗi ở H2 | v2 ở live; hộp thư vận hành vẫn nhận cảnh báo cho sự cố H2 theo R-11 | R-06, R-02, R-11, X-03 |
| AC-139 | Hub H2 mang dấu "không truy cập được" | một lượt health check chạy tay (SPEC-2/R-16) có mạo danh H2 và Gmail API đạt nhưng đọc lịch lỗi | dấu của H2 được gỡ; vẫn có cảnh báo cho lỗi đọc lịch | R-12 |
| AC-140 | Máy chủ production, CPU 65 %, đo mỗi 1 phút | CPU đo được 71 % ở 5 lần đo liên tiếp lúc 10:00:00, 10:01:00, 10:02:00, 10:03:00 và 10:04:00 | hộp thư vận hành nhận đúng một cảnh báo bắt đầu có tiêu đề nêu "CPU" và "production", gửi không muộn hơn 10:09:00 (5 phút sau lần đo thứ 5); lúc 10:03:59 (mới 4 lần đo trên 70 %) chưa có cảnh báo | R-24 |
| AC-141 | Máy chủ production, bộ nhớ 60 %, đo mỗi 1 phút | bộ nhớ đo được 71 % ở 5 lần đo liên tiếp lúc 10:00:00, 10:01:00, 10:02:00, 10:03:00 và 10:04:00 | hộp thư vận hành nhận đúng một cảnh báo bắt đầu có tiêu đề nêu "bộ nhớ" và "production", gửi không muộn hơn 10:09:00, và không có cảnh báo nào về CPU; lúc 10:03:59 (mới 4 lần đo trên 70 %) chưa có cảnh báo | R-24 |
| AC-142 | Máy chủ production, CPU và bộ nhớ đều 65 %, đo mỗi 1 phút | CPU đo được đúng 70 % ở 30 lần đo liên tiếp, rồi bộ nhớ đo được đúng 70 % ở 30 lần đo liên tiếp | không có cảnh báo nào (đúng 70 % không phải trên 70 %) | R-24 |
| AC-143 | Máy chủ production, CPU 65 %, đo mỗi 1 phút | CPU đo được 71 % lúc 10:00:00, 10:01:00, 10:02:00 và 10:03:00, 65 % lúc 10:04:00, rồi 71 % lúc 10:05:00, 10:06:00, 10:07:00 và 10:08:00 | không có cảnh báo tới 10:08:59, vì không có 5 lần đo liên tiếp trên 70 % | R-24 |
| AC-144 | Máy chủ production, đo mỗi 1 phút | CPU đo được 71 % mỗi phút từ 10:00:00 tới 12:30:00, rồi 60 % mỗi phút từ 12:31:00 | hộp thư vận hành nhận đúng 4 cảnh báo về CPU: một cảnh báo bắt đầu (không muộn hơn 10:09:00), hai lần nhắc lại cách nhau 1 giờ, và một cảnh báo hết (sau lần đo thứ 5 không trên 70 % lúc 12:35:00), không cảnh báo theo từng lần đo | R-24, R-11 |
| AC-145 | Máy chủ production, CPU 65 %, đo mỗi 1 phút | CPU đo được 71 % rồi 69 % xen kẽ mỗi phút trong 60 phút | không có cảnh báo nào, vì không có 5 lần đo liên tiếp trên 70 % | R-24 |
| AC-146 | Chuỗi cảnh báo CPU production đang mở (đã gửi cảnh báo bắt đầu), đo mỗi 1 phút | CPU đo được 60 % lúc 12:31:00, 12:32:00, 12:33:00 và 12:34:00, 71 % lúc 12:35:00, rồi 60 % lúc 12:36:00, 12:37:00, 12:38:00, 12:39:00 và 12:40:00 | không có cảnh báo hết hay cảnh báo bắt đầu mới tới 12:39:59 (lần đo 71 % làm đếm lại); chuỗi đóng và hộp thư vận hành nhận đúng một cảnh báo hết nêu "CPU" và "production", gửi sau lần đo 60 % lúc 12:40:00 | R-24 |
| AC-147 | Chuỗi cảnh báo CPU production vừa mở (đã gửi cảnh báo bắt đầu), đo mỗi 1 phút | CPU đo được 71 % rồi 69 % xen kẽ mỗi phút trong 30 phút kế tiếp, chưa tới mốc nhắc 1 giờ | không có thư nào về CPU trong 30 phút đó: không cảnh báo hết, không cảnh báo bắt đầu mới | R-24 |
| AC-148 | Máy chủ production, CPU và bộ nhớ đều 65 %, đo mỗi 1 phút | CPU và bộ nhớ cùng đo được 71 % mỗi phút từ 10:00:00 tới 10:29:00; sau đó CPU đo được 60 % mỗi phút từ 10:30:00 tới 10:34:00 trong khi bộ nhớ vẫn đo 71 % mỗi phút | hộp thư vận hành nhận hai cảnh báo bắt đầu riêng, một có tiêu đề nêu "CPU" và "production", một nêu "bộ nhớ" và "production", mỗi cảnh báo không muộn hơn 10:09:00; sau 10:34:00 chỉ chuỗi CPU kết thúc, nhận một cảnh báo hết nêu "CPU", còn chuỗi bộ nhớ vẫn mở và không nhận cảnh báo hết | R-24 |
| AC-149 | Máy chủ staging có CPU 65 % và máy chủ production có CPU 60 %, đo mỗi 1 phút | CPU của staging đo được 71 % ở 5 lần đo liên tiếp lúc 10:00:00 tới 10:04:00, CPU của production giữ 60 % | hộp thư vận hành (T-07) nhận đúng một cảnh báo bắt đầu có tiêu đề nêu "CPU" và "staging", không muộn hơn 10:09:00; không có cảnh báo nào nêu "production" | R-24 |
| AC-150 | Máy chủ production, CPU 65 %, đo mỗi 1 phút | CPU đo được 71 % lúc 10:00:00, 10:01:00, 10:02:00 và 10:03:00, không có lần đo nào lúc 10:04:00, rồi 71 % lúc 10:05:00, 10:06:00, 10:07:00 và 10:08:00 | không có cảnh báo tới 10:08:59, vì một lần đo thiếu làm chuỗi đứt | R-24 |
| AC-122 | Bản sao lưu lúc 02:00; admin đổi vai trò một tài khoản lúc 10:00, tạo một bản ghi audit | Operator khôi phục từ bản sao lưu 02:00 lúc 14:00 | bản ghi audit lúc 10:00 vẫn còn, và có đúng một bản ghi audit mới cho lần khôi phục lúc 14:00 | R-07, R-18, F-03, P-05 |
| AC-151 | Bản sao lưu lúc 02:00; sau đó lúc 10:00 alias a@ đổi mật khẩu, admin thu hồi vai trò admin của b@, a@ có 2 phiên đang mở và b@ có 1 phiên, một bản ghi audit và một mục lịch sử bảo mật của a@ được tạo; bản phát hành v2 đang ở trạng thái live | Operator khôi phục từ bản sao lưu 02:00 lúc 14:00 | cả 3 phiên bị xóa và a@, b@ phải đăng nhập lại; mật khẩu của a@ và vai trò của b@ về trạng thái lúc 02:00; bản ghi audit và mục lịch sử bảo mật lúc 10:00 còn nguyên; v2 vẫn ở trạng thái live; có đúng một bản ghi audit mới cho lần khôi phục lúc 14:00 | R-07, F-03, P-05 |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Rollback | thời gian rollback một bước | ≤ 15 phút | SRC-1#L348 |
| N-02 | Sao lưu | thời gian giữ bản sao lưu | ≥ 30 ngày | SRC-1#L350 |
| N-03 | Sao lưu | lượng thay đổi tối đa bị mất khi khôi phục | ≤ 24 giờ | SRC-1#L350 |
| N-04 | Sao lưu | thời gian khôi phục toàn bộ | ≤ 4 giờ | SRC-1#L350 |
| N-05 | Sẵn sàng | độ sẵn sàng mỗi tháng của từng chức năng: đăng nhập, mail, lịch, Drive | ≥ 99,5 % | SRC-1#L352 |
| N-06 | Giám sát | thời gian từ lúc app không phản hồi tới cảnh báo | ≤ 5 phút | SRC-1#L352 |
| N-07 | Giám sát | chu kỳ health check | ≤ 15 phút | SRC-1#L370 |
| N-08 | Thời gian phản hồi | p95 của đăng nhập, Inbox, mở thư, lịch tuần, thư mục Drive ở 180 alias | ≤ 2 s | SRC-1#L333, SRC-4#L18 |
| N-09 | Log | thời gian giữ log mặc định | 90 ngày | SRC-1#L326 |
| N-10 | Audit | thời gian giữ bản ghi audit (T-10) | 1 năm | SRC-1#L327, SRC-7#L43 |
| N-11 | Kích thước | file Drive tải lên tối đa mặc định | 256 MB | SRC-1#L351, SRC-7#L35 |
| N-12 | Giám sát | thời gian từ request đầu tiên gặp sự cố hub hoặc tài khoản tới cảnh báo | ≤ 5 phút | SRC-1#L353 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |

## 11. Out of scope

- Phiên, mật khẩu và giới hạn đăng nhập sai: SPEC-1.
- Health check delegation chạy từ khu admin và cấu hình danh tính quản trị directory: SPEC-2.
- Tệp tạm của đính kèm mail và giới hạn từng tệp, từng thư: SPEC-3.
- Kiểm quota Drive mỗi alias khi tải lên: SPEC của module Drive (BRIEF-1/C-38).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-10-27 | Claude | Outline đầu tiên từ BRIEF-1 và SRC-1 |
| 0.1.0 | 2026-10-27 | Claude | Detail: lưới trạng thái, 4 bảng quyết định, 61 AC, đường lỗi trong flow |
| 0.1.0 | 2026-10-27 | Claude | Xử lý review specs/review/SPEC-4-0.1.0.md: thêm trạng thái "live, kiểm lỗi", cột Operator, T-08 tới T-10, DF-10 tới DF-12, N-12, AC-70 tới AC-95; 9 câu hỏi cho owner |
| 0.1.0 | 2026-10-27 | Claude | Áp dụng SRC-10 Q16–Q22 (SRC-10#L45–L51, trả lời SRC-10#L53) cho 7 phát hiện chặn của review 0.1.0: X-07 đổi event thành "bản mới hơn qua kiểm live"; thêm X-12, X-13 (chạy lại kiểm live), P-07, T-11 (bản trước), guard has_previous, định nghĩa lại is_previous và restored; R-02 thiếu hộp thư vận hành thì pipeline từ chối chạy (AC-12 viết lại); R-12 chỉ quy định phát hiện trong 15 phút, cảnh báo theo R-11 (AC-36 viết lại); R-06 khôi phục ràng buộc mạo danh; R-07 khôi phục không đụng audit. Sửa AC yếu AC-57, AC-69, AC-72, AC-82, AC-83; thêm AC-106 tới AC-122 |
| 0.1.0 | 2026-10-27 | Claude | Áp dụng SRC-11 Q1, Q9–Q11 (SRC-11#L21, SRC-11#L38–L40, trả lời SRC-11#L42): Q9 lần phát hành kết thúc khi live và qua kiểm live, failed hoặc rolled back; bỏ S-07 outdated, X-08, X-11, AC-62, AC-89, AC-90, bỏ cột "bản mới hơn lên live" khỏi lưới; Q10 live_check_ok gồm kiểm scope Gmail sau phát hành, sửa R-02, R-06, F-01, AC-92, thêm AC-123, AC-124; Q11 thêm R-23 và P-08 (công tắc bằng chứng mời mail miễn R-04 và khóa R-02, có audit), ngoại lệ trong R-04, thêm AC-125 tới AC-127, làm rõ AC-105, thêm AC-128; Q1 R-12 kiểm mọi hub ít nhất mỗi 15 phút, đặt và gỡ dấu "không truy cập được" |
| 0.1.0 | 2026-10-27 | Claude | Áp dụng SRC-12 Q5, Q6, Q9, Q10 (SRC-12#L30, SRC-12#L31, SRC-12#L40, SRC-12#L41, trả lời SRC-12#L43): R-11 thông báo cho hub bị đánh dấu, cảnh báo theo sự cố hub; R-12 chỉ đặt dấu cho lỗi làm hub không đọc hoặc gửi mail; R-03 và X-10 cho bản ở "live, kiểm lỗi" luôn rollback về bản trước; R-23, R-04, P-08 màn hình vận hành cho vai trò Operator; sửa AC-38; thêm AC-129 tới AC-134 |
| 0.1.0 | 2026-10-27 | Claude | Áp dụng SRC-13 Q1, Q2, Q9–Q12 (SRC-13#L21, SRC-13#L22, SRC-13#L41–L44, trả lời SRC-13#L46): Q1 thay câu trả lời SRC-12#L41: R-23 công tắc là cài đặt cấu hình, đổi bằng lệnh vận hành một bước bằng tài khoản cá nhân có MFA, audit ghi danh tính cá nhân, app không có vai trò hay màn hình vận hành; R-04 nêu lệnh này là ngoại lệ duy nhất; sửa P-08, AC-38, AC-134; Q2 R-12 điều kiện gỡ dấu và lượt chạy tay; Q9 T-10 29/2 thành 28/2, viết lại AC-86; Q10 live_check_ok và R-06 chỉ tính hub không mang dấu; Q11 restored không tính rollback từ "live, kiểm lỗi" (guard, R-03); Q12 phát hành, rollback, khôi phục không ghi đè công tắc; thêm AC-135 tới AC-139 |
| 0.1.1 | 2026-10-27 | Claude | R-09: một máy chủ mỗi môi trường thay cho tự co giãn, cảnh báo khi CPU hoặc bộ nhớ vượt 70 % (SRC-15#L37, SRC-17#L23, SRC-17#L28); thêm AC-140, AC-141 |
| 0.1.1 | 2026-10-27 | Claude | Áp dụng SRC-18 Q5 (SRC-18#L23, trả lời SRC-18#L27): R-09 cảnh báo khi CPU hoặc bộ nhớ vượt 70 % liên tục 5 phút, gửi theo cách gộp của R-11; sửa AC-140, AC-141 (biên 70 % và 5 phút, ghi chú SRC-1#L333 tự co giãn đã được SRC-17 và SRC-18 thay), thêm AC-142 tới AC-144, làm rõ AC-26; R-07 (Q2, SRC-18#L20) đã khớp, không sửa |
| 0.1.1 | 2026-10-27 | Claude | Áp dụng SRC-19 Q1 tới Q5 (SRC-19#L17 tới SRC-19#L21, trả lời SRC-19#L23 "theo đề xuất") theo phát hiện review F-01 tới F-15: cảnh báo CPU và bộ nhớ tách khỏi R-09 thành R-24 (R-09 chỉ còn hiệu năng); đo mỗi 1 phút, 5 lần đo liên tiếp trên 70 % thì cảnh báo trong tối đa 5 phút (N-06), lần đo thiếu làm chuỗi đứt; hết sau 5 lần đo liên tiếp không trên 70 %; nhắc mỗi giờ; hai chuỗi độc lập cho CPU và bộ nhớ, tiêu đề nêu chỉ số và môi trường; cả production và staging; R-24 nêu N-12 và thông báo người dùng của R-11 không áp dụng; bỏ "hoặc sớm hơn" khỏi AC-140 và chuyển ghi chú lịch sử sang R-09 (SRC-17#L23 thay phần tự co giãn của SRC-1#L333, SRC-1#L366 cho từng môi trường); DF-11 thêm chỉ số tài nguyên; viết lại AC-140 tới AC-144, thêm AC-145 tới AC-150 (dao động 71/69, kết thúc, dao động khi chuỗi mở, hai chỉ số, staging, lần đo thiếu); AC-26 giữ nguyên |
| 0.1.1 | 2026-10-27 | Claude | Áp dụng SRC-21 Q2, Q4 (SRC-21#L20, SRC-21#L22, trả lời SRC-21#L24 "theo đề xuất"): Q2 R-07 và F-03 nêu khôi phục xóa toàn bộ phiên đăng nhập, mọi người đăng nhập lại, vì mật khẩu, vai trò và trạng thái quay về bản sao lưu; khôi phục không chạm nhật ký audit, lịch sử bảo mật và trạng thái phát hành (SRC-1#L350); thêm AC-151; Q4 R-10, AC-29, AC-30 đã yêu cầu độ sẵn sàng từng chức năng đo bằng monitor bên ngoài (SRC-1#L352), cách đo là việc của DSN-1, không sửa |
| 0.1.0 | 2026-10-27 | HoaNguyen | Approved; review skipped: Các phát hiện còn lại là đường lỗi, đồng thời và biên; chuyển sang DSN hoặc revision sau, xem docs/phat-hien-chuyen-sang-dsn.md |
| 0.1.1 | 2026-10-28 | HoaNguyen | Approved revision of 0.1.0 (patch): R-09: một EC2 mỗi môi trường thay cho tự co giãn (SRC-17 Q5); R-24: cảnh báo CPU và bộ nhớ, đo mỗi 1 phút, 5 lần đo liên tiếp (SRC-19 Q1 tới Q5); R-07: khôi phục xóa toàn bộ phiên đăng nhập (SRC-21 Q2); review skipped: Các thay đổi cuối theo câu trả lời owner (SRC-18..SRC-21), đã qua review độc lập ở các vòng trước; phát hiện còn lại ghi ở docs/phat-hien-chuyen-sang-dsn.md |
| 0.1.2 | 2026-11-30 | HoaNguyen | Approved revision of 0.1.1 (patch): repin BRIEF-1 1.1.0 (K-31 thêm chữ ký, SRC-144); nội dung không đổi; review skipped: SPEC-1, SPEC-4 chỉ repin BRIEF-1; SPEC-2 0.8.0 phần SRC-85 chấp nhận chưa review |
