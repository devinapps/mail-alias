"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TempFileStore = exports.MAX_UPLOAD_BYTES = void 0;
const promises_1 = require("node:fs/promises");
const node_path_1 = require("node:path");
// SPEC-3/R-19: giới hạn một thư 25 MB, 1 MB là 1 048 576 byte.
exports.MAX_UPLOAD_BYTES = 25 * 1_048_576;
// Trần xả: tối đa 2 lần giới hạn byte và 10 giây, quá thì hủy luồng (không thành vector DoS).
const DRAIN_MAX_BYTES = 2 * exports.MAX_UPLOAD_BYTES;
const DRAIN_MAX_MS = 10_000;
async function drain(iterator, already) {
    let discarded = already;
    const deadline = Date.now() + DRAIN_MAX_MS;
    let timer;
    const expired = new Promise((resolve) => {
        timer = setTimeout(() => resolve('expired'), DRAIN_MAX_MS);
    });
    try {
        while (discarded <= DRAIN_MAX_BYTES && Date.now() < deadline) {
            const next = await Promise.race([iterator.next(), expired]);
            if (next === 'expired' || next.done)
                return;
            discarded += next.value.length;
        }
        await iterator.return?.();
    }
    catch {
        // Client ngắt trong lúc xả: không còn gì để xả.
    }
    finally {
        clearTimeout(timer);
    }
}
// DSN-1/RZ-63, IC-04: byte tệp tạm nằm trên đĩa EC2; metadata ở staged_file (StagedFileRepository).
class TempFileStore {
    tempDir;
    constructor(tempDir) {
        this.tempDir = tempDir;
    }
    pathFor(id) {
        return (0, node_path_1.join)(this.tempDir, id);
    }
    // Ghi nối tiếp từng đoạn và đếm byte thực. `room` là số byte còn được nhận; đoạn làm vượt thì không ghi và dừng đọc.
    async append(path, source, room) {
        const file = await (0, promises_1.open)(path, 'a');
        // Lặp tay: thoát for-await sớm sẽ hủy luồng request và đóng socket trước khi client kịp đọc 413.
        const iterator = source[Symbol.asyncIterator]();
        let written = 0;
        try {
            for (;;) {
                const next = await iterator.next();
                if (next.done)
                    return { written, exceeded: false, interrupted: false };
                const chunk = next.value;
                if (written + chunk.length > room) {
                    // Byte vượt giới hạn không được ghi; phần còn lại của request được xả bỏ (không lưu) để client nhận được 413.
                    await drain(iterator, chunk.length);
                    return { written, exceeded: true, interrupted: false };
                }
                await file.write(chunk);
                written += chunk.length;
            }
        }
        catch {
            return { written, exceeded: false, interrupted: true };
        }
        finally {
            await file.close();
        }
    }
    // DSN-1/RZ-63: đọc cả bản tạm để đính vào thư (trần 25 MB cho mỗi thư, SPEC-3/R-19).
    read(path) {
        return (0, promises_1.readFile)(path);
    }
    remove(path) {
        return (0, promises_1.rm)(path, { force: true });
    }
}
exports.TempFileStore = TempFileStore;
