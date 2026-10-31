import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, ScanCommand } from '@aws-sdk/lib-dynamodb';
import type { LegacyItemScanner } from './dynamodb-account-source';

export interface DynamoScannerOptions {
  region: string;
  // Chỉ dùng cho DynamoDB Local; bỏ trống thì SDK đi theo AWS thật với chuỗi thông tin xác thực mặc định.
  endpoint?: string;
  credentials?: { accessKeyId: string; secretAccessKey: string };
  // Số bản ghi tối đa mỗi trang (mặc định để DynamoDB tự cắt ở 1 MB).
  pageSize?: number;
}

// DSN-1/DEC-17: chỉ nhập `ScanCommand`, không có lệnh ghi nào trong tệp này. Đọc hết các trang theo `LastEvaluatedKey`,
// vì một lần Scan chỉ trả tối đa 1 MB và bỏ trang sau thì bỏ sót tài khoản mà không báo.
export function createDynamoScanner({ region, endpoint, credentials, pageSize }: DynamoScannerOptions): LegacyItemScanner {
  const client = DynamoDBDocumentClient.from(new DynamoDBClient({ region, endpoint, credentials }));
  return {
    async scan(table) {
      const items: Record<string, unknown>[] = [];
      let startKey: Record<string, unknown> | undefined;
      do {
        const page = await client.send(new ScanCommand({ TableName: table, ExclusiveStartKey: startKey, Limit: pageSize }));
        items.push(...(page.Items ?? []));
        startKey = page.LastEvaluatedKey;
      } while (startKey !== undefined);
      return items;
    },
  };
}
