---
review_of: SPEC-6
version: 3.1.0
reviewed_hash: sha256:ce02449027eaa4101a7fb504
---

# Review SPEC-6 3.1.0 (revision of 3.0.0)

- Reviewer: Claude (independent review, read-only)
- Date: 2026-11-08
- Scope: R-01 (greyed Mail/Calendar/Drive icons), AC-57 Given, UI-64 (added), from `node .skyline/skyline.mjs diff SPEC-6`
- Files read:
  - specs/spec/SPEC-6-giao-dien-quan-tri.rev.md (R-01 L186, AC-57 L414, UI-64 L600)
  - specs/src/SRC-82-*.md
  - /Users/honda/.claude/plugins/cache/skyline-plugin/skyline-guard/0.7.4/reference/spec-logic.md

## Findings

| # | Item | Path:line | Type | Problem | Refuting scenario | Owner question | Resolution |
|---|------|-----------|------|---------|-------------------|----------------|------------|
| 1 | R-01, UI-64 sources | SRC-82 front matter (status) | 1 Unsupported | SRC-82 is `status: draft`, not approved; R-01 and UI-64 cite it. | SPEC-6 3.1.0 approved on an unapproved source. | Approve SRC-82 first. | |
| 2 | R-01 greyed icons: AC coverage | SPEC-6 rev L186, L414 | 6 Weak AC (missing) | No AC tests the greyed icons: none checks that admin sees four icons, that Hộp thư/Lịch/Drive are greyed, that clicking does nothing (URL unchanged), or that UI-64 shows. AC-57 only changed its Given. | A build that renders only "Quản trị" (3.0.0 behaviour) or clickable icons passes every AC. | Add ACs: admin at 1280 sees four icons, three greyed; click Hộp thư → stays on page, UI-64 shown; same in 375 drawer. | |
| 3 | UI-64 text, "không bấm được", "chú thích" | SPEC-6 rev L600, L186 | 1 Unsupported / 4 Hidden decision | Owner (SRC-82#L25) answered only "Icons greyed out". Not-clickable and the tooltip come from Claude's proposal (SRC-82#L21), not explicitly accepted. Proposal text was "Tài khoản admin không có hộp thư"; UI-64 extends it to "lịch hay Drive" and adds an English column with no source. | Owner meant greyed but still navigable to an empty-state page: R-01 forbids that. | Confirm: not clickable, tooltip shown, exact VI/EN text? | |
| 4 | R-01 drawer at 375 | SPEC-6 rev L186 | 4 Hidden decision (inference) | Owner was asked about the rail only; R-01 also puts the greyed icons in the 375 drawer. | Owner expects the drawer to list only "Quản trị" plus the seven menu items. | Same four icons (three greyed) in the mobile drawer? | |
| 5 | UI-64 trigger on touch/keyboard | SPEC-6 rev L186, L600 | 8 Missing screen state | No trigger stated for the "chú thích" (hover, focus, tap). At 375 there is no hover; disabled elements usually take no focus, so the text may be unreachable. | Admin on phone taps greyed Hộp thư in the drawer: nothing happens, no explanation visible. | How is UI-64 shown on tap (375) and keyboard focus? Does a tap close the drawer? | |
| 6 | AC-57 Given | SPEC-6 rev L414 | - (verified) | Change from /inbox to /admin/hubs follows SRC-82#L15 (admin cannot open /inbox). Supported. | - | - | |

## Top 3

1. No AC tests the greyed icons at all (F2).
2. SRC-82 is still draft (F1).
3. Not-clickable behaviour and UI-64 text rest on Claude's proposal, not the owner's answer; touch trigger undefined (F3, F5).

## Giải quyết

| Finding | Cách giải quyết |
| --- | --- |
| Không AC | Thêm AC-127 (1280: bốn icon, mờ, chú thích khi rê chuột và focus, bấm không đổi trang) và AC-128 (375: ngăn kéo) |
| SRC-82 draft | Owner duyệt cùng SPEC-6 bằng --with-sources |
| Không bấm được, chữ UI-64 | Owner trả lời câu hỏi kèm đề xuất "không mở gì" và chữ chú thích (SRC-82#L21, #L25); chữ VI/EN thuộc phần Claude soạn đã được chấp nhận (SRC-80#L23, #L27); owner thấy trong diff khi duyệt |
| Ngăn kéo 375 | Ngăn kéo là cột icon ở 375 (R-01 bản 3.0.0); AC-128 |
| Cách hiện chú thích | R-01: khi rê chuột hay focus bàn phím; ở 375 là dòng chữ dưới ba mục mờ |
