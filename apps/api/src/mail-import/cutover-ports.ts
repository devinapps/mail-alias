// DSN-1/API-84: các bước Google của chuyển địa chỉ thuộc PLAN hub, alias, cấp phát (SPEC-2); PLAN-4 gọi qua cổng tiêm vào, hiện thực nối ở PLAN đó.
export interface CutoverPorts {
  // SPEC-3/R-28, DSN-1/RZ-72: MX, SPF đạt cho địa chỉ (hiện thực có thể dùng checkDnsReadiness của provisioning/dns-readiness).
  dnsReady(address: string): Promise<boolean>;
  // SPEC-3/R-27: đổi tên, không xóa, tài khoản cũ; trả địa chỉ mới của tài khoản cũ.
  renameOldAccount(address: string): Promise<{ renamedAddress: string }>;
  // SPEC-3/R-27: địa chỉ còn trỏ về tài khoản cũ (chính hoặc alias tự thêm của tài khoản đã đổi tên).
  addressPointsToOldAccount(address: string): Promise<boolean>;
  addAliasToHub(address: string, hubAddress: string): Promise<void>;
  // SPEC-3/AC-83: gửi 1 thư thử tới địa chỉ và cho biết thư tới nơi hay không.
  sendTestMail(address: string): Promise<{ delivered: boolean }>;
}
