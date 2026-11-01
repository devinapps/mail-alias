import { composeStrings, type UploadItem } from './compose-state';
import { formatSize } from './conversation-state';

const t = composeStrings.uploads;

interface UploadListProps {
  items: readonly UploadItem[];
  onRemove: (key: string) => void;
  onResume: (key: string) => void;
}

// SPEC-3/R-19: mỗi tệp một dòng: tên, kích thước, tiến độ hay trạng thái và nút gỡ.
export function UploadList({ items, onRemove, onResume }: UploadListProps) {
  if (items.length === 0) return null;
  return (
    <ul>
      {items.map((item) => {
        const percent = item.size === 0 ? 100 : Math.floor((item.offset / item.size) * 100);
        return (
          <li key={item.key}>
            <span>
              {item.name}, {formatSize(item.size)}
            </span>{' '}
            {item.status === 'uploading' && <span>{t.progress.replace('{percent}', String(percent))}</span>}
            {item.status === 'done' && <span>{t.done}</span>}
            {item.status === 'failed' && (
              <>
                <span>{item.error ?? t.failed}</span>
                <button type="button" onClick={() => onResume(item.key)}>
                  {t.resume.replace('{name}', item.name)}
                </button>
              </>
            )}
            <button type="button" onClick={() => onRemove(item.key)}>
              {t.remove.replace('{name}', item.name)}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
