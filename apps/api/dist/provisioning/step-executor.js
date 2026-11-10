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
exports.StepExecutor = exports.STEP_ORDER = exports.PROVISIONING_STEPS = void 0;
exports.toStepFailure = toStepFailure;
const common_1 = require("@nestjs/common");
const read_back_1 = require("../google/read-back");
const provisioning_step_repository_1 = require("./provisioning-step.repository");
// DSN-1/RZ-25 bước 4: chạy provisioning_step còn thiếu theo thứ tự group, send_as, calendar, drive_folder (probe là việc của TK-14).
exports.PROVISIONING_STEPS = Symbol('PROVISIONING_STEPS');
exports.STEP_ORDER = ['group', 'send_as', 'calendar', 'drive_folder'];
// Chuyển lỗi của một bước thành StepFailure nêu tên bước; lỗi không lường trước (lỗi lập trình) vẫn ném.
function toStepFailure(step, error) {
    if (error instanceof read_back_1.ReadBackTimeoutError)
        return { kind: 'timeout', message: error.message };
    if (error instanceof read_back_1.ConflictHolderError)
        return { kind: 'conflict', message: error.message, ...(error.holder === undefined ? {} : { holder: error.holder }) };
    const info = (0, read_back_1.googleErrorInfo)(error);
    if (info === undefined)
        throw error;
    return { kind: 'google_error', message: `Bước "${step}" gặp lỗi Google ${info.status} (${info.reason})`, googleStatus: info.status, googleReason: info.reason };
}
let StepExecutor = class StepExecutor {
    steps;
    ordered;
    constructor(steps, steps_) {
        this.steps = steps;
        this.ordered = [...steps_].sort((a, b) => exports.STEP_ORDER.indexOf(a.name) - exports.STEP_ORDER.indexOf(b.name));
    }
    // SPEC-2/R-04: chỉ chạy bước chưa done; dừng ở bước đầu tiên thất bại và nêu tên bước đó.
    async run(input) {
        const done = new Set((await this.steps.list(input.accountId)).filter((row) => row.status === 'done').map((row) => row.step));
        for (const step of this.ordered) {
            const name = step.name;
            if (done.has(name))
                continue;
            const firstCallAt = await this.steps.begin(input.accountId, name, input.clock.now());
            const result = await step.run({ flow: input.flow, address: input.address, hubAddress: input.hubAddress, clock: input.clock, firstCallAt });
            if (result.status === 'done') {
                await this.steps.finish(input.accountId, name, { status: 'done', note: result.note }, input.clock.now());
                continue;
            }
            await this.steps.finish(input.accountId, name, { status: 'failed', error: result.failure.message }, input.clock.now());
            return { failedStep: name, failure: result.failure };
        }
        return {};
    }
};
exports.StepExecutor = StepExecutor;
exports.StepExecutor = StepExecutor = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(provisioning_step_repository_1.ProvisioningStepRepository)),
    __param(1, (0, common_1.Inject)(exports.PROVISIONING_STEPS)),
    __metadata("design:paramtypes", [provisioning_step_repository_1.ProvisioningStepRepository, Array])
], StepExecutor);
