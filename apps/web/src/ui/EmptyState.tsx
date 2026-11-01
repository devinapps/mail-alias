import './ui.css';

// SPEC-5/R-02: câu giải thích ngắn khi danh sách rỗng, không có nút.
export function EmptyState({ message }: { message: string }) {
  return <p className="ui-empty">{message}</p>;
}
