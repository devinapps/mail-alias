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
exports.CalendarStep = void 0;
const common_1 = require("@nestjs/common");
const read_back_1 = require("../../google/read-back");
const step_executor_1 = require("../step-executor");
const workspace_preparer_port_1 = require("../workspace-preparer.port");
// DSN-1/RZ-25 bước `calendar`: qua cổng WorkspacePreparer, chỉ done khi đọc lại thấy (SPEC-2/R-06, 10 phút từ first_call_at).
let CalendarStep = class CalendarStep {
    preparer;
    name = 'calendar';
    constructor(preparer) {
        this.preparer = preparer;
    }
    async run(ctx) {
        const firstCallAt = ctx.firstCallAt ?? ctx.clock.now();
        const target = { address: ctx.address, hubAddress: ctx.hubAddress };
        try {
            await (0, read_back_1.confirmWithReadBack)({ name: this.name, write: () => this.preparer.ensureCalendar(ctx.flow, target), read: () => this.preparer.hasCalendar(ctx.flow, target) }, firstCallAt, { clock: ctx.clock });
            const done = { step: this.name, status: 'done', firstCallAt, ...(this.preparer.deferred === true ? { note: workspace_preparer_port_1.DEFERRED_NOTE } : {}) };
            return done;
        }
        catch (error) {
            return { step: this.name, status: 'failed', firstCallAt, failure: (0, step_executor_1.toStepFailure)(this.name, error) };
        }
    }
};
exports.CalendarStep = CalendarStep;
exports.CalendarStep = CalendarStep = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(workspace_preparer_port_1.WORKSPACE_PREPARER)),
    __metadata("design:paramtypes", [Object])
], CalendarStep);
