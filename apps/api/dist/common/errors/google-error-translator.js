"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isGoogleFailure = isGoogleFailure;
exports.translateGoogleFailure = translateGoogleFailure;
const gmail_mail_client_1 = require("../../google/gmail-mail.client");
const google_errors_1 = require("../../google/google-errors");
const token_provider_1 = require("../../google/token-provider");
const error_codes_1 = require("./error-codes");
function isGoogleFailure(exception) {
    try {
        return exception instanceof google_errors_1.GoogleApiError || exception instanceof gmail_mail_client_1.GmailApiError || exception instanceof token_provider_1.GoogleTokenError;
    }
    catch {
        // Proxy có trap getPrototypeOf ném lỗi: không phải lỗi Google, bộ lọc vẫn trả 500 chuẩn.
        return false;
    }
}
function translateGoogleFailure(exception) {
    return isGoogleFailure(exception) ? { status: 503, code: error_codes_1.ErrorCode.SERVICE_UNAVAILABLE } : undefined;
}
