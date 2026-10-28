// SPEC-4/AC-95: không giá trị mặc định nào trong mã là một địa chỉ email.
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;

export default {
  meta: {
    type: 'problem',
    messages: { emailLiteral: 'Không đặt literal địa chỉ email trong mã; đọc từ cấu hình.' },
    schema: [],
  },
  create(context) {
    function check(node, text) {
      if (EMAIL.test(text)) {
        context.report({ node, messageId: 'emailLiteral' });
      }
    }

    return {
      Literal(node) {
        if (typeof node.value === 'string') {
          check(node, node.value);
        }
      },
      TemplateElement(node) {
        check(node, node.value.cooked ?? node.value.raw);
      },
      JSXText(node) {
        check(node, node.value);
      },
    };
  },
};
