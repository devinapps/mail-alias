"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.HubLoadReader = void 0;
const common_1 = require("@nestjs/common");
const directory_client_1 = require("../google/directory.client");
const google_flow_1 = require("../google/google-flow");
const normalize = (address) => address.trim().toLowerCase();
// SPEC-2/R-12, DSN-1/RZ-33: tải dùng để quyết định đọc ngay từ Google (groups.list userKey=hub và users.aliases.list của hub), không bao giờ đọc
// hub.stored_load. Không giữ trạng thái, không cache: mỗi lần gọi là một lần đọc mới. Lỗi của Google đi tiếp nguyên vẹn, không có tải thay thế.
let HubLoadReader = class HubLoadReader {
    directory;
    constructor(directory) {
        this.directory = directory;
    }
    async read(hubAddress) {
        const flow = google_flow_1.GOOGLE_FLOW.hub;
        const [groups, aliases] = await Promise.all([this.directory.listGroups(flow, { userKey: hubAddress }), this.directory.listUserAliases(flow, hubAddress)]);
        const addresses = new Set([...groups.map((group) => group.email), ...aliases.map((alias) => alias.alias)].map(normalize));
        return { count: addresses.size, addresses };
    }
};
exports.HubLoadReader = HubLoadReader;
exports.HubLoadReader = HubLoadReader = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(directory_client_1.DirectoryClient)),
    __metadata("design:paramtypes", [Object])
], HubLoadReader);
