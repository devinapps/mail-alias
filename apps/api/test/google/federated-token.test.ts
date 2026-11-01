import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFederatedTokenProvider, signAwsRequestV4 } from '../../src/google/federated-token';

// PLAN-3/TK-51, DSN-1/DEC-11, DSN-1/RZ-82, DSN-1/IC-03: nhà cung cấp federatedToken đổi danh tính role IAM của EC2 (AWS GetCallerIdentity ký SigV4)
// lấy token liên kết của Google qua STS. AWS và Google STS đều giả: Google STS là máy chủ HTTP cục bộ; AWS chỉ cung cấp khóa tạm.
const AUDIENCE = '//iam.googleapis.com/projects/123456/locations/global/workloadIdentityPools/test-pool/providers/test-aws';
const REGION = 'ap-southeast-1';
const CREDENTIALS = { accessKeyId: 'AKIDTESTEXAMPLE0001', secretAccessKey: 'test-secret-access-key-0001', sessionToken: 'test-session-token-0001' };
const NOW = Date.UTC(2026, 9, 31, 12, 34, 56);

interface Recorded {
  method: string;
  path: string;
  contentType: string | undefined;
  body: Record<string, unknown>;
}

class FakeGoogleSts {
  readonly requests: Recorded[] = [];
  // Mỗi lần đổi trả một token khác nhau để thấy việc không dùng lại.
  private issued = 0;
  status = 200;
  delayMs = 0;
  private server!: Server;

  async start(): Promise<void> {
    this.server = createServer((req: IncomingMessage, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        this.requests.push({ method: req.method ?? '', path: req.url ?? '', contentType: req.headers['content-type'], body: JSON.parse(text) as Record<string, unknown> });
        const reply = () => {
          res.writeHead(this.status, { 'content-type': 'application/json' });
          res.end(this.status === 200 ? JSON.stringify({ access_token: `federated-token-${++this.issued}`, token_type: 'Bearer', expires_in: 3600 }) : JSON.stringify({ error: 'invalid_grant', error_description: 'secret detail' }));
        };
        if (this.delayMs > 0) setTimeout(reply, this.delayMs);
        else reply();
      });
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
  }

  get url(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/v1/token`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}

interface SubjectToken {
  url: string;
  method: string;
  headers: { key: string; value: string }[];
}

const headerOf = (token: SubjectToken, name: string): string | undefined =>
  token.headers.find((header) => header.key.toLowerCase() === name.toLowerCase())?.value;

describe('PLAN-3/TK-51 signAwsRequestV4', () => {
  // Bộ kiểm thử chính thức của AWS Signature V4 (get-vanilla): khóa AKIDEXAMPLE, 20150830T123600Z, us-east-1, service "service".
  it('DSN-1/DEC-11: chữ ký SigV4 khớp ví dụ chuẩn get-vanilla của AWS', () => {
    const { authorization } = signAwsRequestV4({
      method: 'GET',
      host: 'example.amazonaws.com',
      path: '/',
      query: '',
      headers: {},
      payload: '',
      region: 'us-east-1',
      service: 'service',
      credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY' },
      amzDate: '20150830T123600Z',
    });
    expect(authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31',
    );
  });
});

describe('PLAN-3/TK-51 federatedToken (WIF của role IAM EC2)', () => {
  let sts: FakeGoogleSts;
  let credentialCalls: number;

  beforeEach(async () => {
    sts = new FakeGoogleSts();
    await sts.start();
    credentialCalls = 0;
  });

  afterEach(async () => {
    await sts.stop();
  });

  const provider = (overrides: Partial<Parameters<typeof createFederatedTokenProvider>[0]> = {}) =>
    createFederatedTokenProvider({
      audience: AUDIENCE,
      region: REGION,
      credentials: async () => {
        credentialCalls += 1;
        return CREDENTIALS;
      },
      stsUrl: sts.url,
      now: () => NOW,
      ...overrides,
    });

  it('DSN-1/DEC-11: gửi lên STS của Google subject token là GetCallerIdentity đã ký SigV4, audience đúng, và trả nguyên access token', async () => {
    const token = await provider()();
    expect(token).toBe('federated-token-1');
    expect(sts.requests).toHaveLength(1);
    const [request] = sts.requests;
    expect(request?.method).toBe('POST');
    expect(request?.path).toBe('/v1/token');
    expect(request?.body).toMatchObject({
      audience: AUDIENCE,
      grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
      requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      subjectTokenType: 'urn:ietf:params:aws:token-type:aws4_request',
    });
    const subject = JSON.parse(decodeURIComponent(String(request?.body.subjectToken))) as SubjectToken;
    expect(subject.method).toBe('POST');
    expect(subject.url).toBe(`https://sts.${REGION}.amazonaws.com?Action=GetCallerIdentity&Version=2011-06-15`);
    expect(headerOf(subject, 'host')).toBe(`sts.${REGION}.amazonaws.com`);
    expect(headerOf(subject, 'x-amz-date')).toBe('20261031T123456Z');
    expect(headerOf(subject, 'x-amz-security-token')).toBe(CREDENTIALS.sessionToken);
    expect(headerOf(subject, 'x-goog-cloud-target-resource')).toBe(AUDIENCE);
    expect(headerOf(subject, 'authorization')).toMatch(
      new RegExp(
        `^AWS4-HMAC-SHA256 Credential=${CREDENTIALS.accessKeyId}/20261031/${REGION}/sts/aws4_request, SignedHeaders=host;x-amz-date;x-amz-security-token;x-goog-cloud-target-resource, Signature=[0-9a-f]{64}$`,
      ),
    );
  });

  it('DSN-1/DEC-11: mỗi lần xin đổi lại từ đầu, không lưu token và không lưu khóa tạm: lần hai ra token mới, khóa tạm được hỏi lại', async () => {
    const federatedToken = provider();
    expect(await federatedToken()).toBe('federated-token-1');
    expect(await federatedToken()).toBe('federated-token-2');
    expect(sts.requests).toHaveLength(2);
    expect(credentialCalls).toBe(2);
  });

  it('DSN-1/IC-03: lỗi của STS không mang thân phản hồi hay token, chỉ mã trạng thái', async () => {
    sts.status = 400;
    const failure = await provider()().then(
      () => undefined,
      (error: unknown) => error as Error,
    );
    expect(failure).toBeInstanceOf(Error);
    expect(failure?.message).toContain('400');
    expect(failure?.message).not.toContain('secret detail');
    expect(failure?.message).not.toContain(CREDENTIALS.secretAccessKey);
    expect(failure?.message).not.toContain(CREDENTIALS.sessionToken);
  });

  it('DSN-1/RZ-82: STS trả chậm quá hạn thì lỗi hết hạn thay vì treo', async () => {
    sts.delayMs = 500;
    await expect(provider({ timeoutMs: 50 })()).rejects.toThrow(/timeout/i);
  });

  it('DSN-1/DEC-11: khóa tạm không có session token (khóa dài hạn) thì không gửi header x-amz-security-token', async () => {
    await provider({ credentials: async () => ({ accessKeyId: CREDENTIALS.accessKeyId, secretAccessKey: CREDENTIALS.secretAccessKey }) })();
    const subject = JSON.parse(decodeURIComponent(String(sts.requests[0]?.body.subjectToken))) as SubjectToken;
    expect(headerOf(subject, 'x-amz-security-token')).toBeUndefined();
    expect(headerOf(subject, 'authorization')).toContain('SignedHeaders=host;x-amz-date;x-goog-cloud-target-resource,');
  });
});
