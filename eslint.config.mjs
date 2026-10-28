import tseslint from 'typescript-eslint';
import noEmailLiteral from './tools/eslint-rules/no-email-literal.mjs';

export default [
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/test-results/**',
      '**/playwright-report/**',
      'graft/**',
      // Test được phép dùng địa chỉ email làm dữ liệu mẫu (SPEC-4/AC-95 chỉ nói về mã của app).
      '**/*.test.{ts,tsx,mjs,js}',
      '**/*.spec.{ts,tsx,mjs,js}',
      '**/test/**',
      'e2e/**',
    ],
  },
  {
    files: ['**/*.{ts,tsx,mjs,js}'],
    languageOptions: { parser: tseslint.parser },
    plugins: { local: { rules: { 'no-email-literal': noEmailLiteral } } },
    rules: { 'local/no-email-literal': 'error' },
  },
];
