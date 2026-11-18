---
id: SRC-95
title: Mockup SPEC-5, SPEC-8: thẻ lời mời đầu thư
version: 1.0.0
status: draft
owner: HoaNguyen
kind: mockup
received: 2026-11-18
from: claude
supersedes:
approved_by:
approved_at:
approved_hash:
---
Mockup thẻ lời mời đầu thư và khu đính kèm trong màn hội thoại, theo yêu cầu SRC-94 (mẫu Gmail). Dữ liệu ví dụ lấy từ lời mời thật "Test attach file" (SRC-90). Hai phương án bố cục; owner chọn một.

## Màn hình: Thư lời mời, phương án A: thẻ gọn một cột (SPEC-5/F-02, SPEC-8/F-03, SPEC-8/F-04, SPEC-8/F-05)
- title: Invitation: Test attach file @ Thu Nov 19, 2026 2:30pm - 3:30pm (GMT+7) (code:apps/web/src/mail/ConversationScreen.tsx)
- text: Đình Hoà Nguyễn · 1 giờ trước (code:apps/web/src/mail/MessageCard.tsx)
- section: Thẻ lời mời, nền nhạt, đầu thư (SRC-94#L20, SRC-94#L28)
  - text: Thứ Năm 19/11/2026 · 14:30 – 15:30 (SRC-94#L20, SPEC-8/R-14)
  - title: Test attach file (SRC-94#L20, SPEC-8/DF-03)
  - text: Địa điểm: Ho Chi Minh City, Ho Chi Minh, Vietnam (SRC-90#L45, SPEC-8/R-16)
  - text: Người tổ chức: hoa.nguyen@inapps.net (SRC-94#L20, SPEC-8/DF-07)
  - row:
    - button: Yes (SRC-94#L25, SPEC-8/R-12)
    - button: Maybe (SRC-94#L25, SPEC-8/R-12)
    - button: No (SRC-94#L25, SPEC-8/R-12)
    - button: Tham gia Google Meet → Google Meet (SRC-94#L22, SPEC-8/R-21)
    - link: Mở trên lịch → Lịch (SPEC-8/R-25)
  - row:
    - text: Đính kèm: (SRC-94#L22)
    - link: InApps_Leadership_Operating_Sheet_Q3.xlsx (chip, mở Drive) → Google Drive (SRC-90#L46, SPEC-5/R-20)
- section: Nội dung thư gốc (SRC-94#L28)
  - text: Test attach file / Thursday Nov 19, 2026 · 2:30pm – 3:30pm / Join with Google Meet … (nội dung Google giữ nguyên) (SRC-94#L28, SPEC-5/R-07)
- section: Đính kèm (1) (SPEC-5/R-14, SPEC-5/R-21)
  - row:
    - text: invite.ics · 1,8 KB (SRC-90#L39)
    - button: Tải về (SPEC-5/R-14)
- row:
  - button: Reply (SPEC-5/R-13)
  - button: Reply all (SPEC-5/R-13)
  - button: Forward (SPEC-5/R-13)
- loading: thẻ lời mời hiện khung xám khi đang đọc sự kiện (đề xuất)
- empty: sự kiện chưa có trên lịch: thẻ vẫn có ngày giờ, tiêu đề từ lời mời; nút Yes/Maybe/No đồng bộ trước rồi trả lời (SRC-94#L25)
- error: trả lời lỗi: dòng "Không thực hiện được. Hãy thử lại." dưới hàng nút (SPEC-8/R-12)

## Màn hình: Thư lời mời, phương án B: thẻ hai cột như Gmail (SPEC-5/F-02, SPEC-8/F-03, SPEC-8/F-04, SPEC-8/F-05)
- title: Invitation: Test attach file @ Thu Nov 19, 2026 2:30pm - 3:30pm (GMT+7) (code:apps/web/src/mail/ConversationScreen.tsx)
- text: Đình Hoà Nguyễn · 1 giờ trước (code:apps/web/src/mail/MessageCard.tsx)
- section: Thẻ lời mời, nền nhạt, đầu thư (SRC-94#L20, SRC-94#L28)
  - row:
    - section: Cột trái
      - text: Thứ Năm 19/11/2026 · 14:30 – 15:30 (SRC-94#L20, SPEC-8/R-14)
      - title: Test attach file (SPEC-8/DF-03)
      - text: Địa điểm: Ho Chi Minh City, Ho Chi Minh, Vietnam (SRC-90#L45)
      - text: Người tổ chức: hoa.nguyen@inapps.net (SPEC-8/DF-07)
      - row:
        - button: Yes (SRC-94#L25, SPEC-8/R-12)
        - button: Maybe (SRC-94#L25)
        - button: No (SRC-94#L25)
    - section: Cột phải
      - button: Tham gia Google Meet → Google Meet (SRC-94#L21, SRC-94#L22, SPEC-8/R-21)
      - text: meet.google.com/iik-cozj-jmf (SRC-90#L44, SPEC-8/R-17)
      - text: Tệp đính kèm (SRC-94#L22)
      - link: InApps_Leadership_Operating_Sheet_Q3.xlsx (chip) → Google Drive (SRC-90#L46, SPEC-5/R-20)
      - link: Mở trên lịch → Lịch (SPEC-8/R-25)
- section: Nội dung thư gốc (SRC-94#L28)
  - text: nội dung Google giữ nguyên (SPEC-5/R-07)
- section: Đính kèm (1) (SPEC-5/R-14)
  - row:
    - text: invite.ics · 1,8 KB (SRC-90#L39)
    - button: Tải về (SPEC-5/R-14)
- row:
  - button: Reply (SPEC-5/R-13)
  - button: Reply all
  - button: Forward
- long: ở bề rộng 375 hai cột xếp thành một cột: cột phải xuống dưới cột trái (đề xuất)

## Màn hình: Google Meet (SPEC-8/F-05)
- text: tab mới tới link Meet, không referrer (SPEC-8/R-21)

## Màn hình: Google Drive (SPEC-8/F-03)
- text: tab mới tới link Drive, không referrer (SPEC-8/R-27)

## Màn hình: Lịch (SPEC-8/F-06)
- text: lịch mở đúng sự kiện (SPEC-8/R-25)
