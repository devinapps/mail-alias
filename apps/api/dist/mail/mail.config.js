"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readMailConfig = readMailConfig;
function readMailConfig(config) {
    return {
        signingKeyParam: config.mail.signing_key_param,
        tempDir: config.mail.temp_dir,
        pushAudience: config.gmail_push.oidc_audience,
        pushServiceAccount: config.gmail_push.oidc_service_account,
    };
}
