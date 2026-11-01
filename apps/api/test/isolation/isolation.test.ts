import { OBJECT_KINDS } from './registry';
import { defineIsolationSuite } from './isolation.suite';

// PLAN-5/TK-36, DSN-1/RZ-90: nạp sổ đăng ký loại đối tượng vào bộ khẳng định dùng chung. Job `isolation` của release chạy tệp này (pnpm test:isolation).
defineIsolationSuite(OBJECT_KINDS);
