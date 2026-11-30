---
id: SPEC-10
title: Danh tính Google của alias
version: 0.1.1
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
approved_hash: sha256:62e8f9545f2c0b8816ee6a4a
---

# SPEC-10: Danh tính Google của alias

<!-- Skyline SPEC (project flow, full). One row, one fact. Bare codes (R-01) are this SPEC; anything else is qualified (BRIEF-1/C-02). Each unknown becomes a CLARIFY marker; never guess. -->

## 1. Scope

Hiện thực BRIEF-1/C-67 và BRIEF-1/C-68: mỗi alias có một danh tính Google riêng để dùng trình soạn của Google, kể cả nhận lại các danh tính app cũ đã tạo khi chuyển 50 tài khoản sang hệ thống mới (SRC-108#L19, SRC-109#L23). Đăng nhập vào danh tính đó qua app và mở file trong Google thuộc SPEC-11 (SRC-109#L19).

## 2. Glossary

| Code | Term | Definition | Source |
| --- | --- | --- | --- |
| T-01 | Danh tính | Tài khoản Google riêng của một alias, không có hộp thư, chỉ để soạn tài liệu trong trình soạn của Google; địa chỉ suy ra từ địa chỉ alias, ví dụ ten.doc@ tên miền công ty | SRC-1#L85, SRC-1#L235 |
| T-02 | Địa chỉ danh tính | Địa chỉ suy ra một cách tất định từ địa chỉ alias (chữ hoa thường và khoảng trắng hai đầu được chuẩn hoá) theo R-01 | SRC-1#L235 |
| T-03 | OU danh tính | Đơn vị tổ chức riêng, không tốn licence, chứa mọi danh tính | SRC-1#L236 |
| T-04 | Hạn mức miễn phí | Số tài khoản Cloud Identity miễn phí còn dùng được | SRC-1#L238 |
| T-05 | Dấu của app | Đánh dấu trên danh tính cho biết chính app đã tạo nó cho alias đó | SRC-1#L296 |
| T-06 | Danh tính có sẵn | Danh tính app cũ đã tạo cho alias trước khi chuyển sang hệ thống mới | SRC-109#L20, SRC-109#L23 |
| T-07 | Báo cáo nhận lại | Danh sách lệnh chép danh tính có sẵn in ra cho Operator: danh tính đã ghi lên alias nào và danh tính bị bỏ qua vì không khớp alias nào | SRC-110#L19, SRC-110#L24 |

## 3. Data

| Code | Field | Type | Required | Constraint | Source |
| --- | --- | --- | --- | --- | --- |
| DF-01 | Alias.identityAddress | text | không | rỗng tới khi danh tính được tạo hoặc nhận lại; giá trị theo R-01 | SRC-1#L236 |
| DF-02 | Alias.identityCreatedAt | timestamp | không | ghi cùng DF-01: giờ tạo (R-02) hoặc giờ nhận lại (R-07) | SRC-1#L236, SRC-112#L24 |

## 4. States

| Code | Machine | State | Kind |
| --- | --- | --- | --- |
| S-01 | Danh tính của alias | Chưa có | initial |
| S-02 | Danh tính của alias | Đã có | normal |
| S-04 | Danh tính của alias | Đã gỡ | terminal |

Gỡ hỏng không có trạng thái riêng ở đây: danh tính giữ trạng thái đang có, còn tài khoản ở trạng thái dọn dở SPEC-2/S-04 (clean-up pending) cho tới khi xóa lại gỡ xong (R-08).

Lưới trạng thái × event (ô không có dòng X là bị từ chối):

| State \ Event | mở file trong Google | chép danh tính có sẵn | admin xóa alias |
| --- | --- | --- | --- |
| S-01 Chưa có | X-01, X-02, X-05, X-06, X-07, X-08, X-18 | X-03, X-09 | X-04, X-13 |
| S-02 Đã có | X-10, X-11, X-19 | X-16 | X-12, X-14 |
| S-04 Đã gỡ | refused | refused | refused (alias đã xóa) |

| Code | From | Event | Guard | To | Rules |
| --- | --- | --- | --- | --- | --- |
| X-01 | S-01 | mở file trong Google | access_ok and consented and derivable and not exists and allowance_left | S-02 | R-02, R-03, R-06 |
| X-02 | S-01 | mở file trong Google | access_ok and consented and derivable and exists and own_identity | S-02 | R-05 |
| X-05 | S-01 | mở file trong Google | not access_ok | S-01 | R-02 |
| X-18 | S-01 | mở file trong Google | access_ok and not consented | S-01 | R-02 |
| X-06 | S-01 | mở file trong Google | access_ok and consented and not derivable | S-01 | R-01 |
| X-07 | S-01 | mở file trong Google | access_ok and consented and derivable and exists and not own_identity | S-01 | R-05 |
| X-08 | S-01 | mở file trong Google | access_ok and consented and derivable and not exists and not allowance_left | S-01 | R-06 |
| X-03 | S-01 | chép danh tính có sẵn | matched | S-02 | R-07 |
| X-09 | S-01 | chép danh tính có sẵn | not matched | S-01 | R-07 |
| X-10 | S-02 | mở file trong Google | access_ok and identity_present | S-02 | R-02, R-06 |
| X-19 | S-02 | mở file trong Google | access_ok and not identity_present | S-02 | R-02 |
| X-11 | S-02 | mở file trong Google | not access_ok | S-02 | R-02 |
| X-16 | S-02 | chép danh tính có sẵn | | S-02 | R-10 |
| X-04 | S-01 | admin xóa alias | removal_ok | S-04 | R-08 |
| X-13 | S-01 | admin xóa alias | not removal_ok | S-01 | R-08 |
| X-12 | S-02 | admin xóa alias | removal_ok | S-04 | R-08 |
| X-14 | S-02 | admin xóa alias | not removal_ok | S-02 | R-08 |

Guard: access_ok là lần mở đã qua kiểm quyền file (SRC-1#L303); consented là lần mở không cần đồng ý lộ địa chỉ, hoặc alias đã đồng ý (SRC-1#L245); derivable là R-01 suy ra được địa chỉ; exists là địa chỉ suy ra đã tồn tại ở Google dưới dạng tài khoản hay alias; own_identity là tài khoản đó nằm trong OU danh tính và mang dấu của app cho alias này, hoặc đã được ghi lên alias qua R-07 (R-05); allowance_left là hạn mức miễn phí còn ít nhất 1; identity_present là danh tính đã ghi trên alias còn tồn tại ở Google; matched là danh tính có sẵn khớp alias theo R-07; removal_ok là sau bước gỡ Google xác nhận không còn danh tính own_identity nào ở địa chỉ suy ra lẫn địa chỉ đã ghi.

S-04 là terminal: bản ghi alias đã xóa (SPEC-2/R-08), không sửa, không mở lại.

## 5. Rules

| Code | Rule | Source |
| --- | --- | --- |
| R-01 | Mỗi alias hợp lệ suy ra đúng một địa chỉ danh tính, sau khi đổi chữ in hoa thành chữ nhỏ và bỏ ký tự trắng ở hai đầu; địa chỉ sai dạng, ngoài tên miền công ty, hoặc tự nó là địa chỉ danh tính thì không suy ra gì; địa chỉ danh tính là phần trước @ thêm ".doc", @inapps.net, và địa chỉ có phần trước @ kết thúc bằng ".doc" là địa chỉ danh tính; không suy ra được thì lần mở bị từ chối, alias thấy thông báo "không mở được trong Google" kèm đề nghị dùng trình xem trong app; app không bao giờ đổi, đổi tên hay chuyển đổi chính địa chỉ alias, alias vẫn là alias của hub và vẫn nhận mail | SRC-1#L235, SRC-111#L19, SRC-111#L24, SRC-112#L27, SRC-112#L43 |
| R-02 | App chỉ tạo danh tính khi alias mở file trong Google lần đầu, lần mở đó đã qua kiểm quyền file, và alias đã đồng ý lộ địa chỉ khi lần mở cần đồng ý (SRC-1#L245); alias từ chối đồng ý thì không tạo danh tính và không trừ hạn mức; tạo trong OU danh tính và ghi địa chỉ cùng thời điểm tạo lên alias; lần mở sau không đổi gì ở directory; lần mở bị kiểm quyền từ chối không tạo danh tính; danh tính đã ghi trên alias mà không còn ở Google thì lần mở bị từ chối với thông báo lỗi trong app và báo vận hành, app không tự tạo lại | SRC-1#L236, SRC-112#L20, SRC-112#L43 |
| R-03 | Danh tính được tạo với mật khẩu ngẫu nhiên dài tối thiểu 28 ký tự, bỏ ngay, không lưu, không log, không trả về, không hiển thị; app không có chức năng xem hay đặt lại mật khẩu đó; danh tính không bị buộc đổi mật khẩu ở lần đăng nhập sau | SRC-1#L295, SRC-111#L20, SRC-111#L24 |
| R-04 | Hai lần mở đầu tiên đồng thời của cùng alias kết thúc với đúng một danh tính được ghi cho alias đó, và cả hai lần mở đều mở được file; hạn mức còn 1 mà hai alias khác nhau cùng mở lần đầu thì đúng một alias được tạo danh tính, alias kia thấy thông báo chạm hạn mức như R-06 | SRC-1#L296, SRC-112#L21, SRC-112#L43 |
| R-05 | Địa chỉ suy ra đã tồn tại dưới dạng tài khoản hay alias mà app không tạo cho alias này thì việc tạo thất bại với thông báo nêu địa chỉ bị chiếm, không ghi gì lên alias, không sửa tài khoản hay alias đang giữ địa chỉ đó, không cấp quyền file nào cho địa chỉ đó; danh tính chính app đã tạo cho alias này (trong OU danh tính và mang dấu của app) thì được nhận ra và dùng lại; dấu do app cũ đặt chỉ được tính khi danh tính đã được ghi lên alias qua R-07; danh tính có sẵn bị bỏ qua ở R-07, tài khoản trong OU danh tính mà không mang dấu, và tài khoản mang dấu mà nằm ngoài OU danh tính đều coi là địa chỉ bị chiếm | SRC-1#L296, SRC-112#L22, SRC-112#L43 |
| R-06 | Hạn mức miễn phí bằng 0 thì từ chối tạo danh tính mới với thông báo nêu đã chạm hạn mức, không tạo tài khoản; không bao giờ gán licence Workspace trả phí cho danh tính; alias đã có danh tính vẫn mở được file khi đã chạm hạn mức; danh tính có sẵn đang giữ licence trả phí bị bỏ qua khi nhận lại (R-07) và nêu trong báo cáo nhận lại, app không gỡ licence đó | SRC-1#L238, SRC-112#L23, SRC-112#L43 |
| R-07 | Khi chuyển hệ thống, danh sách danh tính app cũ đã tạo được chép từ dữ liệu app cũ sang; danh tính khớp khi alias của nó có trong hệ thống mới và địa chỉ của nó bằng địa chỉ R-01 suy ra cho alias đó; danh tính khớp được ghi lên alias và coi như do app tạo cho alias đó (R-05); danh tính không khớp (alias đã xóa, địa chỉ lệch) được bỏ qua, nêu trong báo cáo nhận lại, không bị gỡ khỏi Google; lệnh chép chạy xong trước khi đăng nhập app mới được mở; alias đang ở SPEC-2/S-04 (clean-up pending) hay SPEC-2/S-03 (disabled) bị bỏ qua và nêu trong báo cáo; DF-02 ghi giờ nhận lại; lệnh lỗi giữa chừng thì báo cáo nêu các alias đã ghi trước lỗi và lệnh chạy lại được (R-10); mỗi danh tính được ghi lên alias để lại một bản ghi audit nêu alias, địa chỉ danh tính và thời điểm | SRC-109#L20, SRC-109#L23, SRC-110#L19, SRC-110#L24, SRC-112#L24, SRC-112#L43 |
| R-08 | Admin xóa alias thì danh tính của alias bị xóa, tìm theo cả địa chỉ suy ra lẫn địa chỉ đã ghi; chỉ gỡ tài khoản là danh tính của app cho alias này (own_identity: trong OU danh tính và mang dấu của app cho alias này, hoặc đã ghi lên alias qua R-07); tài khoản khác ở địa chỉ suy ra không bị gỡ, không bị sửa (suy từ R-05 và SRC-110#L19); danh tính đã không còn coi như đã gỡ; gỡ thất bại thì báo admin kết quả một phần nêu tên tài khoản còn sót, xóa lại chỉ thử lại bước hỏng; danh tính đã tạo mà chưa ghi lên alias vẫn được tìm thấy và gỡ (SPEC-2/R-08, SPEC-2/R-09); gỡ danh tính là một bước dọn của SPEC-2/R-09: gỡ hỏng thì tài khoản ở SPEC-2/S-04 (clean-up pending), không có máy trạng thái riêng cho việc gỡ | SRC-1#L237, SRC-1#L296, SRC-110#L19, SRC-112#L25, SRC-112#L43 |
| R-09 | Danh tính không tự tạo được file trong Google, để alias không dùng dung lượng Drive chung vượt hạn mức qua danh tính: tạo file mới, tạo bản sao trong trình soạn, tải lên và tạo thư mục đều bị chặn; Doc và Sheet mới chỉ do app tạo, chủ là hub (SRC-1#L243) | SRC-1#L239, SRC-110#L20, SRC-110#L24, SRC-112#L26, SRC-112#L43 |
| R-10 | Chạy lại lệnh chép danh tính có sẵn không đổi alias đã có danh tính; alias đã có danh tính mà dữ liệu app cũ nêu địa chỉ khác thì giữ địa chỉ đang ghi và nêu trong báo cáo nhận lại | SRC-109#L20, SRC-110#L19, SRC-111#L21, SRC-111#L24 |

<!-- decision: R-01 -->
| C: địa chỉ alias đúng dạng sau chuẩn hoá | C: thuộc tên miền công ty | C: tự nó là địa chỉ danh tính | A: kết quả |
| --- | --- | --- | --- |
| N | - | - | không suy ra |
| Y | N | - | không suy ra |
| Y | Y | Y | không suy ra |
| Y | Y | N | suy ra đúng một địa chỉ |

<!-- decision: R-02 -->
| C: qua kiểm quyền file | C: đã đồng ý khi cần | C: alias đã có danh tính | C: danh tính đã ghi còn ở Google | C: R-01 suy ra được | C: địa chỉ đã tồn tại ở Google | C: là danh tính của app cho alias này | C: hạn mức miễn phí ≥ 1 | A: kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N | - | - | - | - | - | - | - | từ chối, không tạo danh tính, không đổi directory |
| Y | N | - | - | - | - | - | - | dừng, không tạo danh tính, không trừ hạn mức |
| Y | Y | Y | Y | - | - | - | - | mở tiếp, không đổi directory |
| Y | Y | Y | N | - | - | - | - | từ chối với thông báo lỗi trong app, báo vận hành, không tạo lại |
| Y | Y | N | - | N | - | - | - | từ chối với thông báo "không mở được trong Google", đề nghị trình xem trong app |
| Y | Y | N | - | Y | Y | Y | - | dùng lại, ghi địa chỉ lên alias |
| Y | Y | N | - | Y | Y | N | - | từ chối với thông báo nêu địa chỉ bị chiếm, không ghi gì |
| Y | Y | N | - | Y | N | - | Y | tạo trong OU danh tính, ghi địa chỉ và thời điểm tạo |
| Y | Y | N | - | Y | N | - | N | từ chối với thông báo nêu đã chạm hạn mức, không tạo tài khoản |

<!-- decision: R-07 -->
| C: alias có trong hệ thống mới | C: alias không ở clean-up pending hay disabled | C: địa chỉ bằng địa chỉ R-01 suy ra cho alias | C: danh tính không giữ licence trả phí | C: alias đã có danh tính | A: kết quả |
| --- | --- | --- | --- | --- | --- |
| N | - | - | - | - | bỏ qua, nêu trong báo cáo, không gỡ khỏi Google |
| Y | N | - | - | - | bỏ qua, nêu trong báo cáo, không gỡ khỏi Google |
| Y | Y | N | - | - | bỏ qua, nêu trong báo cáo, không gỡ khỏi Google |
| Y | Y | Y | N | - | bỏ qua, nêu trong báo cáo, không gỡ licence |
| Y | Y | Y | Y | Y | không đổi alias (R-10) |
| Y | Y | Y | Y | N | ghi lên alias, coi như app tạo, ghi giờ nhận lại và bản ghi audit |

<!-- decision: R-08 -->
| C: còn tài khoản ở địa chỉ suy ra hay địa chỉ đã ghi | C: tài khoản là own_identity | C: Google xác nhận gỡ xong | A: kết quả |
| --- | --- | --- | --- |
| N | - | - | coi như đã gỡ, alias xóa xong |
| Y | N | - | không gỡ, không sửa tài khoản đó; alias xóa xong |
| Y | Y | Y | alias xóa xong |
| Y | Y | N | kết quả một phần nêu tên tài khoản còn sót, tài khoản ở SPEC-2/S-04, xóa lại chỉ thử bước hỏng |

## 6. Permissions

<!-- Columns after Action are actors: BRIEF-n/A-nn. Cells: Y, N, or a rule code (R-nn) meaning "allowed when that rule holds". -->

| Code | Action | BRIEF-1/A-01 Alias user | BRIEF-1/A-02 Admin | BRIEF-1/A-05 Operator |
| --- | --- | --- | --- | --- |
| P-01 | Gây tạo danh tính của mình (qua lần mở file đầu) | R-02 | N | N |
| P-02 | Xem hay đặt lại mật khẩu danh tính | N | N | N |
| P-03 | Gỡ danh tính (qua xóa alias) | N | R-08 | N |
| P-04 | Chạy chép danh tính có sẵn khi chuyển hệ thống | N | N | R-07 |

## 7. Flows

### F-01 Tạo danh tính ở lần mở đầu

1. Alias mở một file trong Google lần đầu; kiểm quyền file qua và alias đã đồng ý khi cần (R-02).
2. App suy ra địa chỉ danh tính (R-01).
3. Địa chỉ chưa tồn tại và hạn mức còn: app tạo danh tính trong OU danh tính, mật khẩu bỏ ngay (R-03), ghi địa chỉ và thời điểm lên alias (X-01); mở tiếp theo SPEC-11.
4. Hai lần mở đầu đồng thời: chỉ một danh tính được ghi, cả hai lần đều mở được file (R-04).

### F-02 Lần mở đầu bị từ chối hay dùng lại

1. Kiểm quyền file không qua: không tạo danh tính (X-05).
2. Alias từ chối đồng ý lộ địa chỉ: dừng, không tạo danh tính (X-18, R-02).
3. Không suy ra được địa chỉ: alias thấy thông báo "không mở được trong Google" và đề nghị dùng trình xem trong app (X-06, R-01).
4. Địa chỉ đã tồn tại và là danh tính của app cho alias này: dùng lại (X-02).
5. Địa chỉ đã tồn tại mà không phải của app cho alias này: alias thấy thông báo nêu địa chỉ bị chiếm (X-07, R-05).
6. Hạn mức miễn phí bằng 0, hay alias thua suất hạn mức cuối: alias thấy thông báo nêu đã chạm hạn mức (X-08, R-06, R-04).
7. Danh tính đã ghi mà không còn ở Google: alias thấy thông báo lỗi trong app, vận hành được báo (X-19, R-02).

### F-03 Nhận lại danh tính có sẵn khi chuyển hệ thống

1. Operator chạy lệnh chép danh tính từ dữ liệu app cũ, trước khi mở đăng nhập app mới (R-07).
2. Danh tính khớp được ghi lên alias kèm giờ nhận lại và bản ghi audit (X-03); không khớp, alias clean-up pending hay disabled, hay danh tính giữ licence trả phí thì bỏ qua (X-09, R-06).
3. Operator thấy báo cáo nhận lại nêu danh tính đã ghi và danh tính bị bỏ qua (R-07).
4. Lệnh lỗi giữa chừng: báo cáo nêu các alias đã ghi trước lỗi; Operator chạy lại (R-07).
5. Chạy lại lệnh không đổi alias đã có danh tính (X-16, R-10).

### F-04 Gỡ danh tính khi xóa alias

1. Admin xóa alias (SPEC-2/R-08).
2. App tìm danh tính theo địa chỉ suy ra và địa chỉ đã ghi rồi gỡ (R-08, X-04, X-12).
3. Gỡ hỏng: admin thấy kết quả một phần nêu tài khoản còn sót, tài khoản ở SPEC-2/S-04 (X-13, X-14); xóa lại chỉ thử bước hỏng (X-12 khi gỡ xong, X-14 khi vẫn hỏng).

## 8. Acceptance criteria

| Code | Given | When | Then | Covers |
| --- | --- | --- | --- | --- |
| AC-01 | Alias " An.Nguyen@InApps.net " (có ký tự trắng hai đầu và chữ in hoa) | App suy ra địa chỉ danh tính | Đúng một địa chỉ được suy ra: "an.nguyen.doc@inapps.net" | R-01 |
| AC-02 | Địa chỉ "an.nguyen@@inapps.net" (sai dạng, đúng tên miền) | App suy ra địa chỉ danh tính | Không suy ra địa chỉ nào | R-01 |
| AC-03 | Địa chỉ "an.nguyen@other.com" ngoài tên miền công ty | App suy ra địa chỉ danh tính | Không suy ra địa chỉ nào | R-01 |
| AC-04 | Địa chỉ đầu vào "an.nguyen.doc@inapps.net" | App suy ra địa chỉ danh tính | Không suy ra địa chỉ nào | R-01 |
| AC-45 | Alias "bao.doc@inapps.net" (phần trước @ kết thúc bằng ".doc"), chưa có danh tính | Alias bấm mở một file mình sở hữu trong Google | Alias thấy thông báo "không mở được trong Google" kèm đề nghị dùng trình xem trong app; không tài khoản nào được tạo | R-01, X-06, F-02 |
| AC-05 | Alias an.nguyen chưa có danh tính, hạn mức còn 1, địa chỉ suy ra chưa tồn tại | Alias mở một file mình sở hữu trong Google | Danh tính được tạo trong OU danh tính; alias ghi địa chỉ danh tính và thời điểm tạo | R-02, R-06, X-01, P-01, F-01 |
| AC-06 | AC-05 vừa xong | Alias mở một file khác trong Google | Không có thay đổi nào ở directory Google; địa chỉ và thời điểm tạo trên alias giữ nguyên | R-02, X-10 |
| AC-07 | Alias chưa có danh tính | Alias mở file của alias khác cùng hub (kiểm quyền từ chối) | Không có danh tính nào được tạo; alias không ghi địa chỉ danh tính | R-02, X-05, F-02 |
| AC-08 | Alias đã có danh tính | Alias mở file trong thùng rác (kiểm quyền từ chối) | Từ chối; directory và alias không đổi | R-02, X-11 |
| AC-46 | Alias an.nguyen chưa có danh tính, hạn mức còn 3; file thuộc người ngoài hub, lần mở cần đồng ý (R-02) | Alias bấm "Không đồng ý" | Không danh tính nào được tạo; hạn mức vẫn còn 3; alias không ghi địa chỉ danh tính | R-02, X-18, F-02 |
| AC-47 | Như AC-46 | Alias bấm "Đồng ý" | Danh tính được tạo; hạn mức còn 2 | R-02, X-01 |
| AC-48 | Alias an.nguyen ghi an.nguyen.doc@inapps.net, tài khoản đó đã bị xóa trong Google Admin | Alias mở một file mình sở hữu | Alias thấy thông báo lỗi trong app; vận hành nhận một cảnh báo nêu an.nguyen; không tài khoản nào được tạo; hạn mức không đổi | R-02, X-19, F-02 |
| AC-09 | Danh tính vừa được tạo ở AC-05 | Đọc bản ghi alias, toàn bộ log và mọi phản hồi API của lần mở | Không chỗ nào chứa mật khẩu của danh tính | R-03 |
| AC-10 | Danh tính vừa được tạo | Xem cờ của tài khoản danh tính ở Google | Không bị buộc đổi mật khẩu ở lần đăng nhập sau | R-03 |
| AC-11 | Alias đăng nhập, có danh tính | Alias tìm chức năng xem hay đặt lại mật khẩu danh tính trong mọi màn hình và API | Bị từ chối: không có chức năng nào như vậy, gọi thẳng đường dẫn đoán được trả 404 | R-03, P-02 |
| AC-12 | Admin đăng nhập, alias an.nguyen có danh tính | Admin tìm chức năng xem hay đặt lại mật khẩu danh tính của an.nguyen | Bị từ chối: không có chức năng nào như vậy | R-03, P-02 |
| AC-13 | Alias chưa có danh tính, hạn mức còn 5 | Hai lần mở đầu tiên của cùng alias gửi đồng thời | Đúng một danh tính tồn tại ở Google và đúng một địa chỉ được ghi trên alias; cả hai lần mở đều mở được file, không lần nào báo địa chỉ bị chiếm | R-04, F-01 |
| AC-49 | Hạn mức còn 1; alias an.nguyen và b.tran đều chưa có danh tính | Hai alias mở file lần đầu đồng thời | Đúng một trong hai được tạo danh tính và mở được file; alias kia thấy thông báo nêu đã chạm hạn mức; hạn mức còn 0 | R-04, R-06, F-02 |
| AC-14 | Địa chỉ suy ra của alias an.nguyen đã là tài khoản của nhân viên khác | Alias mở file lần đầu | Alias thấy thông báo nêu "an.nguyen.doc@inapps.net" bị chiếm; alias không ghi gì; không quyền file nào được cấp cho địa chỉ đó; tài khoản của nhân viên kia giữ nguyên OU, mật khẩu và trạng thái | R-05, X-07, F-02 |
| AC-15 | Địa chỉ suy ra đã là một alias (không phải tài khoản) trên hub khác | Alias mở file lần đầu | Thông báo nêu địa chỉ bị chiếm; không ghi gì; không cấp quyền | R-05, X-07 |
| AC-16 | Địa chỉ suy ra đã là danh tính trong OU danh tính, mang dấu của app cho alias này, nhưng chưa ghi lên alias | Alias mở file lần đầu | Danh tính được dùng lại, địa chỉ ghi lên alias; không tài khoản mới nào được tạo | R-05, X-02, F-02 |
| AC-17 | Địa chỉ suy ra là tài khoản trong OU danh tính nhưng mang dấu của app cho alias khác | Alias mở file lần đầu | Từ chối với thông báo nêu địa chỉ bị chiếm; không ghi gì | R-05, X-07 |
| AC-50 | Danh tính da.xoa.doc@inapps.net mang dấu app cũ bị bỏ qua ở AC-23; admin tạo alias mới da.xoa cho người khác | Alias da.xoa mở file lần đầu | Thông báo nêu "da.xoa.doc@inapps.net" bị chiếm; không ghi gì; tài khoản da.xoa.doc giữ nguyên, không quyền file nào được cấp cho nó | R-05, X-07 |
| AC-51 | Địa chỉ suy ra là tài khoản trong OU danh tính, không mang dấu nào | Alias mở file lần đầu | Thông báo nêu địa chỉ bị chiếm; không ghi gì | R-05, X-07 |
| AC-52 | Địa chỉ suy ra là tài khoản mang dấu của app cho alias này nhưng nằm ngoài OU danh tính | Alias mở file lần đầu | Thông báo nêu địa chỉ bị chiếm; không ghi gì | R-05, X-07 |
| AC-18 | Hạn mức miễn phí còn 0, alias chưa có danh tính | Alias mở file lần đầu | Alias thấy thông báo nêu đã chạm hạn mức; không tài khoản nào được tạo | R-06, X-08, F-02 |
| AC-19 | Hạn mức miễn phí còn 1, alias chưa có danh tính | Alias mở file lần đầu | Danh tính được tạo; hạn mức còn 0 | R-06, X-01 |
| AC-20 | Hạn mức miễn phí còn 0, alias đã có danh tính | Alias mở file | Mở tiếp, không thông báo hạn mức | R-06, X-10 |
| AC-21 | App vừa tạo 3 danh tính qua R-02 | Kiểm licence của từng danh tính đó ở Google | Không danh tính nào được gán licence Workspace trả phí | R-06, N-01 |
| AC-22 | Dữ liệu app cũ có danh tính an.nguyen.doc của alias an.nguyen; an.nguyen có trong hệ thống mới, chưa có danh tính; địa chỉ bằng địa chỉ R-01 suy ra | Operator chạy lệnh chép danh tính lúc 2026-12-01 09:00:00 | Alias an.nguyen ghi địa chỉ an.nguyen.doc@inapps.net và thời điểm 2026-12-01 09:00:00; có một bản ghi audit nêu an.nguyen, an.nguyen.doc@inapps.net và thời điểm đó; báo cáo nêu danh tính đã ghi lên an.nguyen | R-07, X-03, P-04, F-03 |
| AC-53 | Dữ liệu app cũ có danh tính của c.le và d.pham; c.le ở clean-up pending, d.pham ở disabled | Operator chạy lệnh chép danh tính | Cả hai danh tính bị bỏ qua và nêu trong báo cáo; c.le và d.pham không ghi danh tính; tài khoản vẫn còn ở Google | R-07, X-09 |
| AC-54 | Dữ liệu app cũ có danh tính e.vo.doc@inapps.net đang giữ licence Workspace trả phí; e.vo khớp mọi điều kiện khác | Operator chạy lệnh chép danh tính | Danh tính bị bỏ qua và nêu trong báo cáo; licence vẫn còn trên tài khoản; e.vo không ghi danh tính | R-06, R-07, X-09 |
| AC-55 | Dữ liệu app cũ có 3 danh tính khớp; đọc dữ liệu app cũ lỗi sau khi ghi danh tính thứ nhất | Operator chạy lệnh chép, rồi chạy lại sau khi lỗi được khắc phục | Lần chạy đầu: báo cáo nêu alias thứ nhất đã ghi và lệnh dừng vì lỗi; lần chạy lại: hai alias còn lại được ghi, alias thứ nhất không đổi | R-07, R-10, F-03 |
| AC-56 | Kế hoạch cắt chuyển sang app mới | Đối chiếu thứ tự các bước | Bước chạy lệnh chép danh tính hoàn tất đứng trước bước mở đăng nhập app mới | R-07, F-03 |
| AC-23 | Dữ liệu app cũ có danh tính của alias da.xoa, alias này không có trong hệ thống mới | Operator chạy lệnh chép danh tính | Danh tính bị bỏ qua và nêu trong báo cáo; tài khoản vẫn còn ở Google | R-07, X-09, F-03 |
| AC-24 | Dữ liệu app cũ có danh tính b.tran.doc2 của alias b.tran; địa chỉ khác địa chỉ R-01 suy ra cho b.tran | Operator chạy lệnh chép danh tính | Danh tính bị bỏ qua và nêu trong báo cáo; b.tran không ghi danh tính; tài khoản vẫn còn ở Google | R-07, X-09 |
| AC-25 | AC-22 vừa xong, alias an.nguyen ghi danh tính nhận lại | Alias mở file trong Google | Mở tiếp; không tài khoản mới nào được tạo | R-07, X-10 |
| AC-26 | Alias an.nguyen đã ghi danh tính | Operator chạy lại lệnh chép danh tính | Alias an.nguyen không đổi | R-10, X-16, F-03 |
| AC-27 | Alias đăng nhập | Alias tìm cách chạy lệnh chép danh tính qua màn hình hay API của app | Bị từ chối: không có chức năng nào như vậy | P-04 |
| AC-28 | Admin đăng nhập | Admin tìm cách chạy lệnh chép danh tính qua màn hình hay API của app | Bị từ chối: không có chức năng nào như vậy | P-04 |
| AC-29 | Alias an.nguyen có danh tính đã ghi | Admin xóa alias, Google xác nhận gỡ xong | Tài khoản danh tính không còn ở Google; alias xóa xong | R-08, X-12, P-03, F-04 |
| AC-30 | Alias chưa ghi danh tính, nhưng ở Google có danh tính tại địa chỉ suy ra, trong OU danh tính và mang dấu của app cho alias này (tạo xong mà chưa kịp ghi) | Admin xóa alias | Danh tính được tìm thấy theo địa chỉ suy ra và bị gỡ; alias xóa xong | R-08, X-04 |
| AC-42 | Địa chỉ suy ra "an.nguyen.doc@inapps.net" là tài khoản của nhân viên khác (không phải own_identity); alias an.nguyen chưa ghi danh tính | Admin xóa alias an.nguyen | Tài khoản của nhân viên kia vẫn còn, giữ nguyên OU và mật khẩu; alias xóa xong | R-08, X-04 |
| AC-43 | Danh tính có sẵn da.xoa.doc@inapps.net bị bỏ qua ở AC-23 (không own_identity cho alias nào) | Admin xóa một alias khác có địa chỉ suy ra khác | Tài khoản da.xoa.doc@inapps.net vẫn còn ở Google | R-07, R-08 |
| AC-31 | Alias ghi danh tính nhưng tài khoản đã không còn ở Google | Admin xóa alias | Coi như đã gỡ; alias xóa xong, không báo lỗi | R-08, X-12 |
| AC-32 | Alias có danh tính; Google trả lỗi khi gỡ danh tính | Admin xóa alias | Admin thấy kết quả một phần nêu đúng chuỗi "an.nguyen.doc@inapps.net" là tài khoản còn sót; tài khoản an.nguyen ở clean-up pending (SPEC-2/S-04) | R-08, X-14, F-04 |
| AC-33 | AC-32 vừa xảy ra, lần này Google gỡ được tài khoản | Admin xóa lại alias | Chỉ bước gỡ danh tính được thử lại; alias xóa xong | R-08, X-12 |
| AC-40 | AC-32 vừa xảy ra, Google vẫn trả lỗi khi gỡ | Admin xóa lại alias | Admin lại thấy kết quả một phần nêu "an.nguyen.doc@inapps.net" còn sót; tài khoản vẫn ở clean-up pending | R-08, X-14 |
| AC-41 | Alias chưa ghi danh tính; ở Google có danh tính tại địa chỉ suy ra; Google trả lỗi khi gỡ | Admin xóa alias | Admin thấy kết quả một phần nêu tên tài khoản danh tính còn sót | R-08, X-13 |
| AC-34 | Alias an.nguyen có một ticket mở SPEC-11 cấp lúc 10:00:00, còn hiệu lực; admin xóa alias lúc 10:00:10, gỡ danh tính hỏng (AC-32) | Trình duyệt đổi ticket đó lúc 10:00:20 | Bị từ chối (SRC-1#L309); không danh tính nào được tạo hay ghi | R-08 |
| AC-35 | Alias đăng nhập | Alias gọi chức năng xóa alias của admin | Từ chối 403 (SPEC-1/R-16) | P-03 |
| AC-36 | Admin đăng nhập | Admin thử mở file trong Google | Từ chối, không tạo danh tính (SPEC-1/R-16) | P-01 |
| AC-37 | Alias có danh tính | Danh tính tự tạo một Google Doc mới ngay trong Google | Việc tạo bị chặn; không file nào thuộc danh tính | R-09 |
| AC-57 | Danh tính đang mở Doc "Bao cao" của hub với quyền writer | Danh tính chọn tạo bản sao trong trình soạn | Việc tạo bản sao bị chặn; không file nào thuộc danh tính | R-09 |
| AC-58 | Alias có danh tính | Danh tính tải một file PDF lên Drive ngay trong Google | Việc tải lên bị chặn; không file nào thuộc danh tính | R-09 |
| AC-59 | Alias có danh tính | Danh tính tạo một thư mục mới ngay trong Drive | Việc tạo thư mục bị chặn; không thư mục nào thuộc danh tính | R-09 |
| AC-44 | Alias an.nguyen đã ghi an.nguyen.doc@inapps.net; dữ liệu app cũ nêu an.nguyen.doc2@inapps.net cho an.nguyen | Operator chạy lệnh chép danh tính | an.nguyen vẫn ghi an.nguyen.doc@inapps.net; báo cáo nhận lại nêu an.nguyen kèm địa chỉ an.nguyen.doc2@inapps.net là khác địa chỉ đang ghi | R-10, X-16 |
| AC-39 | Alias an.nguyen có danh tính | Đọc lại địa chỉ alias ở Google | an.nguyen vẫn là alias của hub và vẫn nhận mail | R-01 |

## 9. Non-functional

| Code | Quality | Measure | Target | Source |
| --- | --- | --- | --- | --- |
| N-01 | Chi phí licence | Số licence trả phí gán cho danh tính | 0 | SRC-1#L86, SRC-1#L238 |

## 10. Assumptions

| Code | Assumption | Validate by |
| --- | --- | --- |
| ASM-01 | App mới dùng chung GCP project và service account với app cũ, nên quản trị được các danh tính app cũ đã tạo (SRC-108#L30, SRC-108#L35) | Chạy thử lệnh chép danh tính trên staging |

## 11. Out of scope

- Đăng nhập vào danh tính qua app, mở file trong Google, cấp quyền file cho danh tính, audit sự kiện tạo và gỡ danh tính: SPEC-11 (SRC-109#L19).
- Dữ liệu shared Drive/Sheets/Docs của app cũ không chuyển (SRC-108#L31, SRC-108#L36).
- Từ chối tạo alias có phần trước @ kết thúc bằng ".doc": revision riêng của SPEC-2 (SRC-112#L27, SRC-112#L43).

## Change log

| Version | Date | By | Change |
| --- | --- | --- | --- |
| 0.1.0 | 2026-11-25 | Claude | Outline từ BRIEF-1/C-67, BRIEF-1/C-68, SRC-108, SRC-109 |
| 0.1.0 | 2026-11-25 | Claude | Sau review (specs/review/SPEC-10-0.1.0.md): R-05 thêm không sửa tài khoản bị chiếm; R-08 chỉ gỡ own_identity, bảng R-08 thêm điều kiện; R-09 bỏ vế lặp SPEC-11/R-16, bỏ AC-38; sửa AC-01, AC-02, AC-04, AC-14, AC-21, AC-30, AC-32, AC-34; thêm AC-42, AC-43, AC-44; 9 CLARIFY |
| 0.1.0 | 2026-11-25 | Claude | Câu trả lời SRC-112: thay 9 CLARIFY; R-02 tạo sau khi đồng ý, danh tính mất ở Google thì báo lỗi; R-04 cả hai lần mở mở được, alias thua suất cuối thấy chạm hạn mức; R-05 dấu app cũ chỉ tính qua R-07; R-06 bỏ qua danh tính giữ licence trả phí; R-07 thứ tự, trạng thái alias, giờ nhận lại, lỗi giữa chừng, audit; R-08 bỏ S-03, gỡ hỏng dùng SPEC-2/S-04; R-09 bốn cách tự tạo file; R-01 thông báo khi không suy ra được; thêm X-18, X-19, AC-45 tới AC-59 |
| 0.1.0 | 2026-11-25 | Claude | Detail: lưới trạng thái, bảng quyết định R-01, R-02, R-07, R-08, AC-01 tới AC-39; thêm S-03, T-07, R-10 |
| 0.1.0 | 2026-11-25 | HoaNguyen | Approved |
| 0.1.1 | 2026-11-30 | HoaNguyen | Approved revision of 0.1.0 (patch): repin BRIEF-1 1.1.0 (K-31 thêm chữ ký, SRC-144); nội dung không đổi; review skipped: patch chỉ repin BRIEF-1 1.1.0, nội dung không đổi |
