import './ui.css';

interface SkeletonProps {
  // Chữ cho trình đọc màn hình; chuỗi do màn hình truyền vào (DSN-1/RZ-10).
  label: string;
  rows?: number;
}

// SPEC-5/R-02, SRC-25: năm dòng giả trong lúc tải; các dòng ẩn với trình đọc màn hình, chỉ chữ `label` được đọc.
export function Skeleton({ label, rows = 5 }: SkeletonProps) {
  return (
    <div className="ui-skeleton">
      <p role="status" className="ui-visually-hidden">
        {label}
      </p>
      <div aria-hidden="true">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} data-skeleton-row className="ui-skeleton-row" />
        ))}
      </div>
    </div>
  );
}
