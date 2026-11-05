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
  {
    // SPEC-8/R-16, DSN-2/RZ-16: giá trị lời mời chỉ hiện qua text node của React.
    files: ['apps/web/src/calendar/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'SPEC-8/R-16: không dùng dangerouslySetInnerHTML trong apps/web/src/calendar; giá trị lời mời chỉ hiện dạng văn bản.',
        },
      ],
    },
  },
];
