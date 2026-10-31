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
exports.AliasIsolationGuard = exports.IsolatedObject = exports.ISOLATED_OBJECT = exports.ALIAS_OBJECT_LOOKUP = void 0;
exports.aliasObjectNotFound = aliasObjectNotFound;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const error_codes_1 = require("../errors/error-codes");
const session_guard_1 = require("./session.guard");
// SPEC-4/R-14, DSN-1/RZ-90, DSN-1/IC-05: không sở hữu, không tồn tại và id sai định dạng đều ném đúng lỗi này (cùng status, code, không details),
// nên bộ lọc lỗi toàn cục trả cùng thân và header (chỉ mã tham chiếu ngẫu nhiên của SPEC-4/R-17 khác nhau). Không bao giờ 403.
function aliasObjectNotFound() {
    return new error_codes_1.AppError(error_codes_1.ErrorCode.NOT_FOUND, 404);
}
exports.ALIAS_OBJECT_LOOKUP = Symbol('ALIAS_OBJECT_LOOKUP');
exports.ISOLATED_OBJECT = 'mailAlias:isolatedObject';
// Gắn trên handler hay controller nhận id đối tượng trong tham số đường dẫn `param` (mặc định `id`).
const IsolatedObject = (kind, param = 'id') => (0, common_1.SetMetadata)(exports.ISOLATED_OBJECT, { kind, param });
exports.IsolatedObject = IsolatedObject;
// Phạm vi của guard: id không qua được bộ giải mã đường dẫn của Express (percent-encoding hỏng, ví dụ đường dẫn kết thúc bằng một dấu phần trăm đơn) bị Express từ chối
// với 400 trước mọi guard, nên guard này không thấy và không sửa được lớp id đó; ánh xạ lỗi đó sang 404 hay 401 phải làm ở chỗ khác (chờ owner quyết).
// Thời gian phản hồi: id sai định dạng (quá dài hoặc không phải chuỗi) trả sớm không chạm DB, còn id hợp lệ định dạng phải tra DB nên chậm hơn.
// Chấp nhận vì chỉ lộ việc id hợp lệ về định dạng, không lộ id có tồn tại hay thuộc alias nào.
//
// Giới hạn độ dài id trước khi tra để id khổng lồ không chạm DB; mọi id dài hơn là "sai định dạng".
const MAX_ID_LENGTH = 256;
// Chạy trước handler. Thiếu cổng tra hay lỗi của cổng thì từ chối (lỗi truyền ra bộ lọc: 500, không lộ chi tiết), không bao giờ cho qua.
let AliasIsolationGuard = class AliasIsolationGuard {
    reflector;
    lookup;
    constructor(reflector, lookup) {
        this.reflector = reflector;
        this.lookup = lookup;
    }
    async canActivate(context) {
        const meta = this.reflector.getAllAndOverride(exports.ISOLATED_OBJECT, [context.getHandler(), context.getClass()]);
        if (meta === undefined)
            return true;
        const request = context.switchToHttp().getRequest();
        // Alias lấy từ phiên server, không từ request (SPEC-3/R-03).
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        if (!this.lookup)
            throw new Error('ALIAS_OBJECT_LOOKUP chưa được cấu hình');
        const id = request.params?.[meta.param];
        // Phiên admin không có hộp thư: không alias nào để tra, trả cùng 404.
        if (session.role !== 'alias' || typeof id !== 'string' || id === '' || id.length > MAX_ID_LENGTH)
            throw aliasObjectNotFound();
        // Chỉ đúng `true` mới là sở hữu: giá trị truthy khác (1, {}, 'true') từ cổng lỗi kiểu bị từ chối.
        if ((await this.lookup.owns(meta.kind, session.accountId, id)) !== true)
            throw aliasObjectNotFound();
        return true;
    }
};
exports.AliasIsolationGuard = AliasIsolationGuard;
exports.AliasIsolationGuard = AliasIsolationGuard = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Optional)()),
    __param(1, (0, common_1.Inject)(exports.ALIAS_OBJECT_LOOKUP)),
    __metadata("design:paramtypes", [core_1.Reflector, Object])
], AliasIsolationGuard);
