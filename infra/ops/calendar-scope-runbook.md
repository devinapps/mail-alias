# Runbook: scope Calendar và test phát hành Lịch (PLAN-9/TK-22)

Nguồn: DSN-2/DEC-05, IC-05, IC-06, RSK-02; SPEC-8/AC-15, AC-36; SRC-1 TC-46 (dòng 421) và TC-107.

## 0. Bật Calendar API trong project của service account

API chưa bật trả 403 giống lỗi quyền hay scope (SRC-1 TC-106, dòng 481). Mở https://console.cloud.google.com/apis/library/calendar-json.googleapis.com?project=inapps-mail-alias và bấm Enable nếu chưa bật.

## 1. Danh sách scope đầy đủ hiện hành

Trang ủy quyền domain-wide THAY TOÀN BỘ danh sách cũ bằng danh sách vừa nhập (SRC-1 TC-46). Thêm một scope mà quên một scope cũ là cắt quyền của mọi alias. Luôn nhập lại đủ danh sách dưới đây.

Danh sách lấy từ `apps/api/src/google/scopes.ts` (nguồn duy nhất). Khi tệp đó đổi, cập nhật mục này trong cùng commit.

```
https://www.googleapis.com/auth/admin.directory.user.readonly,https://www.googleapis.com/auth/admin.directory.user,https://www.googleapis.com/auth/admin.directory.group,https://www.googleapis.com/auth/apps.groups.settings,https://www.googleapis.com/auth/gmail.modify,https://www.googleapis.com/auth/gmail.settings.sharing,https://www.googleapis.com/auth/gmail.send,https://www.googleapis.com/auth/calendar,https://www.googleapis.com/auth/calendar.readonly,https://www.googleapis.com/auth/drive.readonly
```

Từng scope:

| Khóa trong scopes.ts | Scope |
| --- | --- |
| directory_user_readonly | `https://www.googleapis.com/auth/admin.directory.user.readonly` |
| directory_user | `https://www.googleapis.com/auth/admin.directory.user` |
| directory_group | `https://www.googleapis.com/auth/admin.directory.group` |
| groups_settings | `https://www.googleapis.com/auth/apps.groups.settings` |
| gmail_modify | `https://www.googleapis.com/auth/gmail.modify` |
| gmail_settings_sharing | `https://www.googleapis.com/auth/gmail.settings.sharing` |
| gmail_send | `https://www.googleapis.com/auth/gmail.send` |
| calendar (mới, DSN-2/DEC-05) | `https://www.googleapis.com/auth/calendar` |
| calendar_readonly | `https://www.googleapis.com/auth/calendar.readonly` |
| drive_readonly | `https://www.googleapis.com/auth/drive.readonly` |

## 2. Workspace admin nhập lại danh sách

1. Đăng nhập Google Admin console bằng tài khoản super admin.
2. Vào Security > Access and data control > API controls > Manage Domain Wide Delegation (Bảo mật > API controls > Ủy quyền toàn miền).
3. Tìm dòng có Client ID của service account backend của môi trường (staging hoặc production). Chép lại danh sách scope đang có vào ghi chú, để so sánh và khôi phục nếu cần.
4. Bấm Edit (Chỉnh sửa). Xóa ô OAuth scopes, dán NGUYÊN chuỗi ở mục 1 (một dòng, các scope cách nhau bằng dấu phẩy).
5. So từng scope trên màn hình với bảng ở mục 1: đủ 10 dòng, không thiếu, không sai chính tả. Bấm Authorize (Ủy quyền).
6. Ghi vào nhật ký vận hành: ngày giờ, người sửa, môi trường, danh sách trước và sau.

## 3. "Vẫn chạy" ngay sau khi sửa không chứng minh gì

Token đã cấp trước khi sửa vẫn dùng được tới khoảng 1 giờ (SRC-1 TC-107). App chạy bình thường ngay sau khi sửa KHÔNG có nghĩa danh sách đúng: lỗi có thể chỉ hiện ra muộn, khi token cũ hết hạn. Chỉ kết quả `scope-check` (lấy token mới cho từng scope, bỏ cache) mới là bằng chứng.

## 4. Chạy `scope-check` sau mỗi lần sửa

Lệnh worker `scope-check` (DSN-1/API-93) chạy trên EC2 của môi trường, qua SSM Run Command hoặc phiên SSM:

```
node dist/worker.js scope-check            # mọi hub của môi trường
node dist/worker.js scope-check <địa chỉ hub>   # một hub
```

Kết quả phải là đạt cho mọi scope ở mọi hub. Lỗi nào cũng nêu nguyên nhân (scope chưa ủy quyền, API chưa bật, thiếu Token Creator, hộp thư thiếu hoặc bị khóa); khi có lỗi scope chưa ủy quyền, quay lại mục 2 và nhập lại đủ danh sách. Lệnh này cũng chạy theo lịch mỗi 15 phút, nhưng sau khi sửa phải chạy ngay theo yêu cầu, không chờ lịch.

## 5. Test phát hành SPEC-8/AC-36 với Google thật

Test `apps/api/test/google-real/calendar-rsvp.real.test.ts`: alias A tạo sự kiện mời alias B (cùng hub), lời mời được nhập vào lịch của B, rồi B chọn Yes 5 lần liên tiếp và mỗi lần đọc lại phải là `accepted` (DSN-2/RSK-02). Sự kiện được xóa sau khi chạy. Không tạo Meet (IC-06).

Mặc định test bị bỏ qua. Chạy trên máy có danh tính AWS được pool WIF của môi trường tin, sau khi `scope-check` đạt:

```
cd apps/api
GOOGLE_REAL=1 \
GOOGLE_REAL_HUB=<hub thử nghiệm> \
GOOGLE_REAL_ALIAS_A=<alias A trên hub đó, có send-as đã xác minh> \
GOOGLE_REAL_ALIAS_B=<alias B trên cùng hub, có send-as đã xác minh> \
GOOGLE_REAL_SERVICE_ACCOUNT=<email service account> \
GOOGLE_REAL_WIF_AUDIENCE=//iam.googleapis.com/projects/<số>/locations/global/workloadIdentityPools/<pool>/providers/<provider> \
GOOGLE_REAL_AWS_REGION=<region> \
npx vitest run test/google-real/calendar-rsvp.real.test.ts
```

Cần thêm: Docker cho PostgreSQL của test (như các test khác). Test chờ tối đa 3 phút cho lời mời tới hộp thư hub. Đạt khi test `SPEC-8/AC-36` xanh. Ghi kết quả (ngày, hub, đạt/lỗi) vào nhật ký phát hành.

## 6. Kiểm tay SPEC-8/AC-15: nút Accept/Decline ở Gmail và Outlook

1. Trong app (staging), đăng nhập một alias có send-as đã xác minh.
2. Tạo sự kiện có tiêu đề tiếng Việt dài 200 ký tự, khách là một hộp thư Gmail (@gmail.com) và một hộp thư Outlook (@outlook.com hoặc Microsoft 365), rồi Lưu.
3. Ở mỗi hộp thư nhận:
   - tiêu đề thư bắt đầu bằng "Invitation:" và tiêu đề sự kiện tới nguyên vẹn;
   - thư hiện nút Accept và Decline (Gmail: Yes/No/Maybe hoặc Accept/Decline; Outlook: Accept/Tentative/Decline).
4. Chụp màn hình từng hộp thư. Ghi kết quả: ngày, alias, hai địa chỉ nhận, đạt/lỗi từng hộp thư, đường dẫn ảnh. Lỗi ở hộp thư nào thì AC-15 chưa đạt.
5. Xóa sự kiện thử trong app sau khi kiểm.
