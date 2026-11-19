import { useEffect, useState } from 'react';
import { fetchItems, type DriveItem, type DrivePage } from '../drive/api';
import { uploadErrorText, uploadFile } from '../drive/UploadPanel';
import { useStrings } from '../i18n';
import { Button } from '../ui/Button';

export interface PickedFile {
  fileId: string;
  name: string;
  kind: string;
}

// SPEC-8/R-29, DSN-2/RZ-29: hộp "Thêm tệp" đọc Drive API-01 (chỉ Drive của alias), mở thư mục, chỉ chọn tệp; tải lên thư mục đang mở theo luồng DSN-3.
export function AttachFileDialog({ onPick, onClose }: { onPick: (file: PickedFile) => void; onClose: () => void }) {
  const strings = useStrings().eventForm;
  const [folder, setFolder] = useState<string | undefined>(undefined);
  const [page, setPage] = useState<DrivePage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    let live = true;
    setPage(null);
    fetchItems({ view: 'folder', folder }).then(
      (next) => live && setPage(next),
      (failure: unknown) => live && setError(uploadErrorText(failure)),
    );
    return () => {
      live = false;
    };
  }, [folder]);

  const pick = (item: DriveItem) => onPick({ fileId: item.id, name: item.name, kind: item.kind });

  // SPEC-8/R-29: lỗi tải lên (quá cỡ, hết dung lượng) hiện câu lỗi của Drive trong hộp; form giữ nguyên.
  const upload = async (file: File | undefined) => {
    if (file === undefined || page === null) return;
    setError(null);
    setUploading(true);
    try {
      pick(await uploadFile(file, page.breadcrumb[page.breadcrumb.length - 1].id, () => {}));
    } catch (failure) {
      setError(uploadErrorText(failure));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div role="dialog" aria-label={strings.addFile} className="cal-attach-dialog">
      <h4>{strings.addFile}</h4>
      {page !== null && (
        <nav className="cal-attach-crumbs">
          {page.breadcrumb.map((crumb) => (
            <button key={crumb.id} type="button" onClick={() => setFolder(crumb.id)}>
              {crumb.name}
            </button>
          ))}
        </nav>
      )}
      {page !== null && page.items.length === 0 && <p>{strings.driveEmpty}</p>}
      {page !== null && page.items.length > 0 && (
        <ul className="cal-attach-list">
          {page.items.map((item) => (
            <li key={item.id}>
              <button type="button" data-kind={item.kind === 'folder' ? 'folder' : 'file'} onClick={() => (item.kind === 'folder' ? setFolder(item.id) : pick(item))}>
                {item.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error !== null && (
        <p role="alert" className="cal-attach-error">
          {error}
        </p>
      )}
      <label className="cal-attach-upload">
        {strings.uploadFile}
        <input
          type="file"
          disabled={uploading || page === null}
          onChange={(event) => {
            void upload(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </label>
      <div className="cal-form-actions">
        <Button onClick={onClose}>{strings.close}</Button>
      </div>
    </div>
  );
}
