"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sessionCookie = exports.readSessionToken = exports.clearedSessionCookie = exports.SESSION_COOKIE = void 0;
// Cookie phiên được định nghĩa một nơi duy nhất ở common/session-cookie; tệp này chỉ giữ đường import cũ.
var session_cookie_1 = require("../common/session-cookie");
Object.defineProperty(exports, "SESSION_COOKIE", { enumerable: true, get: function () { return session_cookie_1.SESSION_COOKIE; } });
Object.defineProperty(exports, "clearedSessionCookie", { enumerable: true, get: function () { return session_cookie_1.clearedSessionCookie; } });
Object.defineProperty(exports, "readSessionToken", { enumerable: true, get: function () { return session_cookie_1.readSessionToken; } });
Object.defineProperty(exports, "sessionCookie", { enumerable: true, get: function () { return session_cookie_1.sessionCookie; } });
