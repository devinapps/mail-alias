"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hubUsability = hubUsability;
exports.loadHubUsability = loadHubUsability;
// DSN-1/RZ-08, SPEC-1/R-08: hub dùng được = account.hub_id có, hub.state = 'enabled' và hub.unreachable_since rỗng (hub đang
// retiring vẫn dùng được). Admin không cần hub. `no_hub` gồm cả hub bị tắt hay bị gỡ (R-08a); `unreachable` là hub mang dấu (R-08b).
function hubUsability(account, hub) {
    if (account.role !== 'alias')
        return 'usable';
    if (account.hubId === null || hub === null || hub.state !== 'enabled')
        return 'no_hub';
    return hub.unreachableSince === null ? 'usable' : 'unreachable';
}
async function loadHubUsability(db, account) {
    if (account.role !== 'alias' || account.hubId === null)
        return hubUsability(account, null);
    const { rows } = await db.query('SELECT state, unreachable_since FROM hub WHERE id = $1', [
        account.hubId,
    ]);
    return hubUsability(account, rows[0] ? { state: rows[0].state, unreachableSince: rows[0].unreachable_since } : null);
}
