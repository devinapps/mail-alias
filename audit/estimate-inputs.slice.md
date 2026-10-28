## Inputs (mailAlias, model of 2026-10-28)

Project type: **Công cụ nội bộ, back-office** (`internal`): BA ×0.9, Design ×0.8, QC ×0.9, Review ×0.9. người dùng đã biết, UI dùng thư viện component có sẵn.

| SPEC | Title | Depth | BP (auto) | Adjusted | Outline factor | BP used | Clarity |
| --- | --- | --- | --- | --- | --- | --- | --- |
| SPEC-1 | Đăng nhập, phiên, mật khẩu và vai trò | full | 57 |  |  | 57 | clear |
| SPEC-2 | Quản lý alias, hub và cấp phát trên Google | full | 78 | -9 (Phần để sau theo SRC-22#L25: R-14 đối soát, R-17 thông báo, R-18 chuyển đổi, R-19 chuyển hub, R-20 nâng cấp, R-21 retire (audit/slice-15-11.json)) |  | 69 | clear |
| SPEC-3 | Mail | full | 69 | -4 (Phần để sau theo SRC-22#L25: R-26, R-27 nhập thư cũ, R-32 quay lại hộp thư thật (audit/slice-15-11.json)) |  | 65 | clear |
| SPEC-4 | Nền tảng và vận hành | full | 68.5 | -2 (Phần để sau: R-23 công tắc bằng chứng mời mail, gắn với pha Calendar và Drive (phán đoán trong audit/slice-15-11.json)) |  | 66.5 | clear |

| Feature | Platform | Screens | SP |
| --- | --- | --- | --- |
| SPEC-1 | web | 3 | 4 |
| SPEC-1 | admin | 3 | 3 |
| SPEC-2 | admin | 8 | 11 |
| SPEC-3 | web | 6 | 8.5 |
| Shared | web | 3 | 2 |

Tech Factor items: Tích hợp lõi: Google Workspace Directory và Gmail API qua ủy quyền không key, đọc lại có thử lại (BRIEF-1/K-04, K-05, DSN-1/DEC-11) +0.1; Tích hợp ngoài: Gmail push qua Pub/Sub (DSN-1/DEC-05) +0.05; Tích hợp ngoài: Amazon SES gửi cảnh báo (DSN-1/DEC-13) +0.05; Security và compliance: cô lập nội dung từng alias, audit chỉ thêm, RBAC, khóa đăng nhập (SPEC-1/R-12, R-19, SPEC-3/R-01) +0.1; Performance và SLA có số liệu: N-01 1,5 s, N-02 1 s, 99,5 % (SPEC-3/N-01, N-02, SPEC-4/N-05) +0.1; Migration dữ liệu từ app cũ (SPEC-1/R-20, SPEC-2/R-22, SPEC-3/R-26) +0.1

Coefficients after the project type: k_BA 0.144, k_DS 0.224, k_QCF 0.108, k_QCUI 0.0864, review_rate 0.108.
