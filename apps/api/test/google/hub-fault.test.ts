import { describe, expect, it } from 'vitest';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { GoogleUnavailableError } from '../../src/google/google-errors';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { HubFaultError } from '../../src/google/hub-fault';
import { ImpersonationDeniedError, type ImpersonationGate } from '../../src/google/impersonation-gate';
import { GoogleTokenError, type TokenProvider } from '../../src/google/token-provider';

const HUB_ID = '00000000-0000-4000-8000-000000000002';
const request = { flow: GOOGLE_FLOW.hub, mailbox: 'h2@example.invalid', scope: 'https://www.googleapis.com/auth/gmail.readonly', hubId: HUB_ID } as const;

function auth(gateError?: Error, tokenError?: Error): GoogleAuthService {
  const gate = { assertAllowed: async () => { if (gateError) throw gateError; } } as unknown as ImpersonationGate;
  const tokens = { getToken: async () => { if (tokenError) throw tokenError; return 'tok'; } } as unknown as TokenProvider;
  return new GoogleAuthService(gate, tokens);
}

describe('DSN-1/RZ-87 CMP-05 phân loại lỗi mức hub trên đường request', () => {
  it.each([
    ['invalid_grant', new GoogleTokenError('token_request_failed', 'token_exchange', 400, 'invalid_grant')],
    ['unauthorized_client', new GoogleTokenError('token_request_failed', 'token_exchange', 401, 'unauthorized_client')],
    ['thiếu Token Creator (signJwt 403)', new GoogleTokenError('token_request_failed', 'sign_jwt', 403, 'PERMISSION_DENIED')],
  ])('DSN-1/RZ-87 mạo danh hub thất bại (%s) thành HubFaultError mang hub_id và bước impersonation', async (_name, error) => {
    const thrown = await auth(undefined, error).getAccessToken(request).catch((e: unknown) => e);
    expect(thrown).toBeInstanceOf(HubFaultError);
    expect(thrown).toMatchObject({ hubId: HUB_ID, step: 'impersonation' });
  });

  it('DSN-1/RZ-87 hub không tồn tại (không còn trong danh sách hub) thành HubFaultError', async () => {
    const thrown = await auth(new ImpersonationDeniedError(GOOGLE_FLOW.hub)).getAccessToken(request).catch((e: unknown) => e);
    expect(thrown).toMatchObject({ hubId: HUB_ID, step: 'impersonation' });
    expect(thrown).toBeInstanceOf(HubFaultError);
  });

  it.each([
    ['lỗi mạng khi lấy token', new GoogleTokenError('timeout', 'token_exchange')],
    ['token 5xx', new GoogleTokenError('token_request_failed', 'token_exchange', 503, 'backendError')],
    ['Gmail 503', new GoogleUnavailableError({ status: 503, reason: 'backendError' })],
  ])('DSN-1/RZ-87 %s không phải lỗi hub: đi qua nguyên vẹn', async (_name, error) => {
    const thrown = await auth(undefined, error).getAccessToken(request).catch((e: unknown) => e);
    expect(thrown).toBe(error);
  });

  it('DSN-1/RZ-87 lời gọi không mang hub_id (ngoài đường request của alias) không bị phân loại', async () => {
    const error = new GoogleTokenError('token_request_failed', 'token_exchange', 400, 'invalid_grant');
    const { hubId: _omit, ...plain } = request;
    expect(await auth(undefined, error).getAccessToken(plain).catch((e: unknown) => e)).toBe(error);
  });
});
