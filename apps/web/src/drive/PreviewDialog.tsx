import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { Button } from '../ui/Button';
import { Skeleton } from '../ui/Skeleton';
import { DriveApiError, type DrivePreview, fetchPreview } from './api';
import { formatBytes } from './DriveScreen';
import '../admin/accounts/dialogs.css';
import { liveStrings, useStrings } from '../i18n';

// PLAN-10/TK-15: chữ tự chọn chờ owner xác nhận khi duyệt giao diện; "Download" theo SPEC-9/AC-68.
export const previewStrings = liveStrings((s) => s.drivePreview);

const IMAGES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/avif']);
const TEXTS = new Set(['text/plain', 'text/csv', 'text/markdown']);

// SPEC-9/R-16, AC-49: loại so theo phần trước dấu chấm phẩy, không phân biệt hoa thường.
const baseType = (kind: string | undefined) => (kind ?? '').split(';')[0].trim().toLowerCase();

function Body({ preview }: { preview: DrivePreview }) {
  const previewStrings = useStrings().drivePreview;
  const [text, setText] = useState<string>();
  const type = baseType(preview.kind);
  const url = preview.previewUrl;
  const isText = url !== null && TEXTS.has(type);
  useEffect(() => {
    if (!isText) return;
    void apiFetch(url)
      .then((response) => response.text())
      .then(setText, () => setText(previewStrings.loadError));
  }, [url, isText]);
  // SPEC-9/R-16: chỉ loại trong danh sách cho phép; còn lại (HTML, SVG...) chỉ Tải về.
  if (url === null) return <p>{previewStrings.noPreview}</p>;
  if (IMAGES.has(type)) return <img className="drive-preview-image" src={url} alt={preview.name} />;
  // PDF trong trình xem có sẵn của trình duyệt. Chrome không hiển thị PDF trong iframe có sandbox, nên dùng <object> (báo cáo kiểm thử U2);
  // trình xem PDF không chạy script của trang, và loại này đã nằm trong danh sách cho phép của SPEC-9/R-16.
  if (type === 'application/pdf')
    return (
      <object className="drive-preview-frame" data={url} type="application/pdf" aria-label={preview.name}>
        <p>{previewStrings.noPreview}</p>
      </object>
    );
  // Văn bản luôn là chữ, không bao giờ là markup.
  if (isText) return text === undefined ? <Skeleton label={previewStrings.loading} /> : <pre className="drive-preview-text">{text}</pre>;
  return <p>{previewStrings.noPreview}</p>;
}

interface PreviewDialogProps {
  id: string;
  onClose: () => void;
  onDownload: () => void;
}

// SPEC-9/F-04, R-16: xem trước có tên, cỡ, loại và nút Tải về.
export function PreviewDialog({ id, onClose, onDownload }: PreviewDialogProps) {
  const previewStrings = useStrings().drivePreview;
  const [state, setState] = useState<{ preview?: DrivePreview; error?: string }>({});
  useEffect(() => {
    setState({});
    fetchPreview(id).then(
      (preview) => setState({ preview }),
      (error: unknown) => setState({ error: (error instanceof DriveApiError && error.text) || previewStrings.loadError }),
    );
  }, [id]);
  const { preview, error } = state;
  return (
    <div className="dialog-overlay">
      <div role="dialog" aria-modal="true" aria-label={preview?.name ?? previewStrings.loading} className="dialog-box drive-preview">
        {preview === undefined ? (
          error === undefined ? (
            <Skeleton label={previewStrings.loading} />
          ) : (
            <p>{error}</p>
          )
        ) : (
          <>
            <h2>{preview.name}</h2>
            <p className="drive-preview-meta">
              <span>{preview.size === null ? '—' : formatBytes(preview.size)}</span> · <span>{preview.kind}</span>
            </p>
            <Body preview={preview} />
          </>
        )}
        <div className="drive-dialog-actions">
          <Button onClick={onClose}>{previewStrings.close}</Button>
          {preview !== undefined && (
            <Button variant="primary" onClick={onDownload}>
              {previewStrings.download}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
