// SPEC-1/R-06, DSN-1/RZ-06: @Public() là cách duy nhất miễn guard phiên. SessionGuard chỉ đọc metadata PUBLIC_ROUTE; metadata
// nào khác không miễn gì. Mọi route gắn nó phải có trong public-routes.reviewed.ts (test so khớp).
export { PUBLIC_ROUTE, Public } from '../common/guards/session.guard';
