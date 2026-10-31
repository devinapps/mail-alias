"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Public = exports.PUBLIC_ROUTE = void 0;
// SPEC-1/R-06, DSN-1/RZ-06: @Public() là cách duy nhất miễn guard phiên. SessionGuard chỉ đọc metadata PUBLIC_ROUTE; metadata
// nào khác không miễn gì. Mọi route gắn nó phải có trong public-routes.reviewed.ts (test so khớp).
var session_guard_1 = require("../common/guards/session.guard");
Object.defineProperty(exports, "PUBLIC_ROUTE", { enumerable: true, get: function () { return session_guard_1.PUBLIC_ROUTE; } });
Object.defineProperty(exports, "Public", { enumerable: true, get: function () { return session_guard_1.Public; } });
