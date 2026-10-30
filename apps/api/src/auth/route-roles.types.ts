// Hình dạng tối thiểu của một route đã khám phá (test/support/routes.ts trả kiểu rộng hơn, tương thích).
export interface DiscoveredLike {
  method: string;
  path: string;
  public: boolean;
  roles: readonly string[] | undefined;
}
