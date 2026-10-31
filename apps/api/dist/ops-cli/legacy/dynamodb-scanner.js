"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createDynamoScanner = createDynamoScanner;
const client_dynamodb_1 = require("@aws-sdk/client-dynamodb");
const lib_dynamodb_1 = require("@aws-sdk/lib-dynamodb");
// DSN-1/DEC-17: chỉ nhập `ScanCommand`, không có lệnh ghi nào trong tệp này. Đọc hết các trang theo `LastEvaluatedKey`,
// vì một lần Scan chỉ trả tối đa 1 MB và bỏ trang sau thì bỏ sót tài khoản mà không báo.
function createDynamoScanner({ region, endpoint, credentials, pageSize }) {
    const client = lib_dynamodb_1.DynamoDBDocumentClient.from(new client_dynamodb_1.DynamoDBClient({ region, endpoint, credentials }));
    return {
        async scan(table) {
            const items = [];
            let startKey;
            do {
                const page = await client.send(new lib_dynamodb_1.ScanCommand({ TableName: table, ExclusiveStartKey: startKey, Limit: pageSize }));
                items.push(...(page.Items ?? []));
                startKey = page.LastEvaluatedKey;
            } while (startKey !== undefined);
            return items;
        },
    };
}
