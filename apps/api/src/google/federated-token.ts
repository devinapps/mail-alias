import { createHash, createHmac } from 'node:crypto';
import { SESv2Client } from '@aws-sdk/client-sesv2';

// PLAN-3/TK-51, DSN-1/DEC-11, DSN-1/RZ-82: danh tính WIF của backend. Role IAM của EC2 chứng minh với Google bằng một yêu cầu AWS GetCallerIdentity
// đã ký SigV4 (subject token); Google STS đổi nó lấy access token liên kết. Mỗi lần gọi đổi lại từ đầu: không lưu token, không lưu khóa tạm
// (DSN-1/IC-03), không có key tải về. Lỗi chỉ mang bước và mã trạng thái, không mang thân phản hồi, token hay khóa.

export interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  // Có khi là khóa tạm của role IAM (EC2); vắng khi là khóa dài hạn.
  sessionToken?: string;
}

export interface FederatedTokenOptions {
  // Tên đầy đủ của provider trong pool WIF: //iam.googleapis.com/projects/<số>/locations/global/workloadIdentityPools/<pool>/providers/<provider>.
  audience: string;
  // Region ký cho STS của AWS (khóa cấu hình, không lấy từ AWS_REGION như alert-sender.ts).
  region: string;
  // Mặc định: chuỗi nhà cung cấp mặc định của AWS SDK có sẵn trong repo (role IAM của EC2), hỏi lại mỗi lần xin.
  credentials?: () => Promise<AwsCredentials>;
  // Chỉ để test với máy chủ giả cục bộ.
  stsUrl?: string;
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
}

export const DEFAULT_GOOGLE_STS_URL = 'https://sts.googleapis.com/v1/token';
export const DEFAULT_FEDERATED_TIMEOUT_MS = 8_000;
const MAX_RESPONSE_BYTES = 65_536;
const CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
const STS_QUERY = 'Action=GetCallerIdentity&Version=2011-06-15';

const sha256Hex = (value: string): string => createHash('sha256').update(value).digest('hex');
const hmac = (key: string | Buffer, value: string): Buffer => createHmac('sha256', key).update(value).digest();

export interface SignAwsRequestInput {
  method: string;
  host: string;
  path: string;
  // Query đã mã hóa và sắp xếp theo tên.
  query: string;
  // Header ký thêm ngoài host và x-amz-date (tên bất kỳ chữ hoa thường); x-amz-security-token nếu có do người gọi đưa vào.
  headers: Record<string, string>;
  payload: string;
  region: string;
  service: string;
  credentials: Pick<AwsCredentials, 'accessKeyId' | 'secretAccessKey'>;
  // Dạng YYYYMMDDTHHMMSSZ.
  amzDate: string;
}

// AWS Signature Version 4.
export function signAwsRequestV4(input: SignAwsRequestInput): { authorization: string } {
  const headers = new Map<string, string>([['host', input.host], ['x-amz-date', input.amzDate]]);
  for (const [name, value] of Object.entries(input.headers)) headers.set(name.toLowerCase(), value.trim());
  const names = [...headers.keys()].sort();
  const canonicalHeaders = names.map((name) => `${name}:${headers.get(name)}\n`).join('');
  const signedHeaders = names.join(';');
  const canonicalRequest = [input.method, input.path, input.query, canonicalHeaders, signedHeaders, sha256Hex(input.payload)].join('\n');
  const date = input.amzDate.slice(0, 8);
  const scope = `${date}/${input.region}/${input.service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', input.amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${input.credentials.secretAccessKey}`, date), input.region), input.service), 'aws4_request');
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  return { authorization: `AWS4-HMAC-SHA256 Credential=${input.credentials.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}` };
}

// Dùng lại cấu hình xác thực của @aws-sdk/client-sesv2 (đã có trong repo) để không thêm dependency AWS: chuỗi nhà cung cấp mặc định, tức role IAM của EC2.
function defaultCredentials(region: string): () => Promise<AwsCredentials> {
  const provider = new SESv2Client({ region }).config.credentials;
  return async () => {
    const { accessKeyId, secretAccessKey, sessionToken } = await provider();
    return { accessKeyId, secretAccessKey, ...(sessionToken === undefined ? {} : { sessionToken }) };
  };
}

const toAmzDate = (epochMs: number): string => new Date(epochMs).toISOString().replace(/[-:]|\.\d{3}/g, '');

async function readLimited(response: Response): Promise<string | undefined> {
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel().catch(() => undefined);
      return undefined;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function createFederatedTokenProvider(options: FederatedTokenOptions): () => Promise<string> {
  const credentials = options.credentials ?? defaultCredentials(options.region);
  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const stsUrl = options.stsUrl ?? DEFAULT_GOOGLE_STS_URL;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FEDERATED_TIMEOUT_MS;
  const host = `sts.${options.region}.amazonaws.com`;

  return async () => {
    const signal = AbortSignal.timeout(timeoutMs);
    let aws: AwsCredentials;
    try {
      aws = await credentials();
    } catch {
      throw new Error('federated token: AWS credentials unavailable');
    }
    const amzDate = toAmzDate(now());
    const extra: Record<string, string> = { 'x-goog-cloud-target-resource': options.audience };
    if (aws.sessionToken !== undefined && aws.sessionToken !== '') extra['x-amz-security-token'] = aws.sessionToken;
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
    let status: number;
    let text: string | undefined;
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
    } catch (error) {
      const name = (error as { name?: unknown } | null)?.name;
      throw new Error(name === 'TimeoutError' || name === 'AbortError' ? 'federated token: STS timeout' : 'federated token: STS request failed');
    }
    if (status < 200 || status >= 300) throw new Error(`federated token: STS refused (${status})`);
    let token: unknown;
    try {
      token = (JSON.parse(text ?? '') as { access_token?: unknown }).access_token;
    } catch {
      token = undefined;
    }
    if (typeof token !== 'string' || token === '') throw new Error('federated token: STS returned no access token');
    return token;
  };
}
