"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.PasswordHasher = exports.ARGON2ID_PARAMS = void 0;
const node_crypto_1 = require("node:crypto");
const common_1 = require("@nestjs/common");
const argon2 = __importStar(require("argon2"));
const bcrypt = __importStar(require("bcryptjs"));
// Tham số Argon2id do kỹ sư chọn (DSN-1/RZ-03 chỉ chốt thuật toán, gói `argon2` và salt trong chuỗi PHC): bằng mặc định
// của gói `argon2` 0.45, ghi tường minh để nâng gói không âm thầm đổi tham số (needsRehash so với các giá trị này).
exports.ARGON2ID_PARAMS = { memoryCost: 65_536, timeCost: 3, parallelism: 4 };
const ARGON2ID_PREFIX = '$argon2id$';
// Băm bcrypt của app cũ (bcryptjs, lambda/auth.js:1): `$2a$`, `$2b$` hoặc `$2y$`.
const BCRYPT_PREFIX = /^\$2[aby]\$/;
let PasswordHasher = class PasswordHasher {
    // DSN-1/RZ-02: băm giả sinh lúc khởi động, cùng tham số, cho đường địa chỉ không tồn tại. Mật khẩu ngẫu nhiên bị bỏ đi.
    dummyHash = this.hash((0, node_crypto_1.randomBytes)(32).toString('base64url'));
    // SPEC-1/R-03: Argon2id, salt ngẫu nhiên do gói sinh và nằm trong chuỗi PHC.
    hash(password) {
        return argon2.hash(password, { type: argon2.argon2id, ...exports.ARGON2ID_PARAMS });
    }
    // true chỉ khi mật khẩu khớp rõ ràng (SPEC-1/R-03); chuỗi băm không theo định dạng đã biết, hay đúng tiền tố mà hỏng
    // (argon2 và bcryptjs ném lỗi), thì false: đăng nhập vẫn nhận thất bại chung thay vì 500 (SPEC-1/R-02).
    async verify(hash, password) {
        try {
            if (hash.startsWith(ARGON2ID_PREFIX))
                return await argon2.verify(hash, password);
            // SPEC-1/R-20: băm bcrypt chuyển nguyên từ app cũ vẫn đăng nhập được.
            if (BCRYPT_PREFIX.test(hash))
                return await bcrypt.compare(password, hash);
        }
        catch {
            return false;
        }
        return false;
    }
    // DSN-1/RZ-20: mọi băm không phải Argon2id theo tham số hiện tại phải băm lại sau lần verify đúng.
    needsRehash(hash) {
        return !hash.startsWith(ARGON2ID_PREFIX) || argon2.needsRehash(hash, exports.ARGON2ID_PARAMS);
    }
    // DSN-1/RZ-02: chạy argon2.verify trên băm giả để địa chỉ không tồn tại tốn cùng thời gian; luôn false.
    async verifyUnknownAccount(password) {
        await argon2.verify(await this.dummyHash, password);
        return false;
    }
};
exports.PasswordHasher = PasswordHasher;
exports.PasswordHasher = PasswordHasher = __decorate([
    (0, common_1.Injectable)()
], PasswordHasher);
