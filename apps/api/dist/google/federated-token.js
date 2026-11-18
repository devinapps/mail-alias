"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_FEDERATED_TIMEOUT_MS = exports.DEFAULT_GOOGLE_STS_URL = void 0;
exports.signAwsRequestV4 = signAwsRequestV4;
exports.createFederatedTokenProvider = createFederatedTokenProvider;
const node_crypto_1 = require("node:crypto");
const client_sesv2_1 = require("@aws-sdk/client-sesv2");
exports.DEFAULT_GOOGLE_STS_URL = 'https://sts.googleapis.com/v1/token';
exports.DEFAULT_FEDERATED_TIMEOUT_MS = 8_000;
const MAX_RESPONSE_BYTES = 65_536;
const CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
const STS_QUERY = 'Action=GetCallerIdentity&Version=2011-06-15';
const sha256Hex = (value) => (0, node_crypto_1.createHash)('sha256').update(value).digest('hex');
const hmac = (key, value) => (0, node_crypto_1.createHmac)('sha256', key).update(value).digest();
// AWS Signature Version 4.
function signAwsRequestV4(input) {
    const headers = new Map([['host', input.host], ['x-amz-date', input.amzDate]]);
    for (const [name, value] of Object.entries(input.headers))
        headers.set(name.toLowerCase(), value.trim());
    const names = [...headers.keys()].sort();
    const canonicalHeaders = names.map((name) => `${name}:${headers.get(name)}\n`).join('');
    const signedHeaders = names.join(';');
    const canonicalRequest = [input.method, input.path, input.query, canonicalHeaders, signedHeaders, sha256Hex(input.payload)].join('\n');
    const date = input.amzDate.slice(0, 8);
    const scope = `${date}/${input.region}/${input.service}/aws4_request`;
    const stringToSign = ['AWS4-HMAC-SHA256', input.amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
    const signingKey = hmac(hmac(hmac(hmac(`AWS4${input.credentials.secretAccessKey}`, date), input.region), input.service), 'aws4_request');
    const signature = (0, node_crypto_1.createHmac)('sha256', signingKey).update(stringToSign).digest('hex');
    return { authorization: `AWS4-HMAC-SHA256 Credential=${input.credentials.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}` };
}
// Dùng lại cấu hình xác thực của @aws-sdk/client-sesv2 (đã có trong repo) để không thêm dependency AWS: chuỗi nhà cung cấp mặc định, tức role IAM của EC2.
function defaultCredentials(region) {
    const provider = new client_sesv2_1.SESv2Client({ region }).config.credentials;
    return async () => {
        const { accessKeyId, secretAccessKey, sessionToken } = await provider();
        return { accessKeyId, secretAccessKey, ...(sessionToken === undefined ? {} : { sessionToken }) };
    };
}
const toAmzDate = (epochMs) => new Date(epochMs).toISOString().replace(/[-:]|\.\d{3}/g, '');
async function readLimited(response) {
    if (response.body === null)
        return '';
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done)
            break;
        total += value.byteLength;
        if (total > MAX_RESPONSE_BYTES) {
            await reader.cancel().catch(() => undefined);
            return undefined;
        }
        chunks.push(value);
    }
    return Buffer.concat(chunks).toString('utf8');
}
function createFederatedTokenProvider(options) {
    const credentials = options.credentials ?? defaultCredentials(options.region);
    const doFetch = options.fetch ?? fetch;
    const now = options.now ?? Date.now;
    const stsUrl = options.stsUrl ?? exports.DEFAULT_GOOGLE_STS_URL;
    const timeoutMs = options.timeoutMs ?? exports.DEFAULT_FEDERATED_TIMEOUT_MS;
    const host = `sts.${options.region}.amazonaws.com`;
    return async () => {
        const signal = AbortSignal.timeout(timeoutMs);
        let aws;
        try {
            aws = await credentials();
        }
        catch {
            throw new Error('federated token: AWS credentials unavailable');
        }
        const amzDate = toAmzDate(now());
        const extra = { 'x-goog-cloud-target-resource': options.audience };
        if (aws.sessionToken !== undefined && aws.sessionToken !== '')
            extra['x-amz-security-token'] = aws.sessionToken;
        const { authorization } = signAwsRequestV4({
            method: 'POST',
            host,
            path: '/',
            query: STS_QUERY,
            headers: extra,
            payload: '',
            region: options.region,
            service: 'sts',
            credentials: aws,
            amzDate,
        });
        const subjectToken = JSON.stringify({
            url: `https://${host}?${STS_QUERY}`,
            method: 'POST',
            headers: [
                { key: 'Authorization', value: authorization },
                { key: 'host', value: host },
                { key: 'x-amz-date', value: amzDate },
                ...Object.entries(extra).map(([key, value]) => ({ key, value })),
            ],
        });
        let status;
        let text;
        try {
            const response = await doFetch(stsUrl, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    audience: options.audience,
                    grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
                    requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
                    scope: CLOUD_PLATFORM_SCOPE,
                    subjectTokenType: 'urn:ietf:params:aws:token-type:aws4_request',
                    subjectToken: encodeURIComponent(subjectToken),
                }),
                redirect: 'error',
                signal,
            });
            status = response.status;
            text = await readLimited(response);
        }
        catch (error) {
            const name = error?.name;
            throw new Error(name === 'TimeoutError' || name === 'AbortError' ? 'federated token: STS timeout' : 'federated token: STS request failed');
        }
        if (status < 200 || status >= 300)
            throw new Error(`federated token: STS refused (${status})`);
        let token;
        try {
            token = JSON.parse(text ?? '').access_token;
        }
        catch {
            token = undefined;
        }
        if (typeof token !== 'string' || token === '')
            throw new Error('federated token: STS returned no access token');
        return token;
    };
}
