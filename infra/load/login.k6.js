// Kiểm tải đăng nhập (SPEC-1/AC-45, DSN-1/RZ-85): 180 người dùng đồng thời, mỗi người một tài khoản seed, 10 phút, p95 <= 2 s.
// Chạy trên staging: k6 run -e BASE_URL=https://... -e LOAD_DOMAIN=... -e LOAD_PASSWORD=... infra/load/login.k6.js
import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL;
const DOMAIN = __ENV.LOAD_DOMAIN;

export const options = {
  scenarios: {
    login: { executor: 'constant-vus', vus: 180, duration: '10m' },
  },
  thresholds: {
    http_req_duration: ['p(95)<=2000'],
    http_req_failed: ['rate==0'],
  },
};

export default function () {
  const address = `load-${String(__VU).padStart(3, '0')}@${DOMAIN}`;
  const response = http.post(`${BASE_URL}/api/auth/login`, JSON.stringify({ address, password: __ENV.LOAD_PASSWORD }), { headers: { 'content-type': 'application/json' } });
  check(response, { 'đăng nhập 200': (r) => r.status === 200 });
}
