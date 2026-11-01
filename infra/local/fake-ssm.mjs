// SSM giả chỉ cho máy local (PLAN-4/TK-62): trả GetParameter với một khóa cố định để API khởi động mà không cần AWS.
// Không kiểm chữ ký, không lưu gì. API gọi tới đây nhờ AWS_ENDPOINT_URL_SSM (xem script local:api trong package.json).
import { createServer } from 'node:http';

const PORT = Number(process.env.FAKE_SSM_PORT ?? 4311);
const LOCAL_SIGNING_KEY = 'khoa-ky-chi-co-o-local-khong-dung-cho-staging-hay-production';

createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    response.setHeader('content-type', 'application/x-amz-json-1.1');
    if (request.headers['x-amz-target'] !== 'AmazonSSM.GetParameter') {
      response.statusCode = 400;
      response.end(JSON.stringify({ __type: 'UnsupportedOperation' }));
      return;
    }
    const { Name } = JSON.parse(body || '{}');
    response.end(JSON.stringify({ Parameter: { Name, Type: 'SecureString', Value: LOCAL_SIGNING_KEY } }));
  });
}).listen(PORT, '127.0.0.1', () => console.log(`SSM giả ở http://127.0.0.1:${PORT}`));
