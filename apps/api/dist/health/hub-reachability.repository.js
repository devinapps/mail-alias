"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.HubReachabilityRepository = void 0;
const common_1 = require("@nestjs/common");
const transaction_1 = require("../db/transaction");
// DSN-1/DM-15: hub.unreachable_since và hub.gmail_fail_streak. Mọi hàm chạy trong giao dịch của người gọi, sau khi khóa dòng hub.
let HubReachabilityRepository = class HubReachabilityRepository {
    async lock(tx, hubId) {
        const { rows } = await (0, transaction_1.selectForUpdate)(tx, 'SELECT unreachable_since, gmail_fail_streak FROM hub WHERE id = $1', [hubId]);
        return rows[0] ? { unreachableSince: rows[0].unreachable_since, gmailFailStreak: rows[0].gmail_fail_streak } : null;
    }
    async save(tx, hubId, unreachableSince, gmailFailStreak) {
        await tx.query('UPDATE hub SET unreachable_since = $2, gmail_fail_streak = $3 WHERE id = $1', [hubId, unreachableSince, gmailFailStreak]);
    }
};
exports.HubReachabilityRepository = HubReachabilityRepository;
exports.HubReachabilityRepository = HubReachabilityRepository = __decorate([
    (0, common_1.Injectable)()
], HubReachabilityRepository);
