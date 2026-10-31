-- Role mà migration 0004 cấp quyền cho (DSN-1/RZ-19); ở staging và production hạ tầng tạo chúng. NOLOGIN: chỉ để migration chạy được.
CREATE ROLE mailalias_api NOLOGIN;
CREATE ROLE mailalias_audit_cleanup NOLOGIN;
