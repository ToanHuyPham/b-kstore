import { useEffect, useState } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { tagDelete, tagRename, tagsList, type TagSummary } from './commands';
import { Dialog } from './Dialog';
import { Icon } from './icons';
import { cleanName } from './text';

type Props = { onClose: () => void; onChanged: () => void };

/** Đổi tên và xóa Nhãn (US-07). Đổi tên thì mọi Sách đổi theo; xóa chỉ gỡ Nhãn, không qua Thùng rác. */
export function TagsDialog({ onClose, onChanged }: Props) {
  const [tags, setTags] = useState<TagSummary[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [deleting, setDeleting] = useState<TagSummary | null>(null);
  // Mỗi lần đọc lại thì vẽ lại các ô tên: đổi tên không được thì ô hiện lại tên đang lưu.
  const [generation, setGeneration] = useState(0);

  const load = () =>
    tagsList().then((list) => {
      setTags(list);
      setGeneration((g) => g + 1);
    }, setError);
  useEffect(() => {
    load();
  }, []);

  async function rename(tag: TagSummary, name: string) {
    if (cleanName(name) === tag.name) return;
    setError(null);
    try {
      await tagRename(tag.id, name);
      onChanged();
    } catch (e) {
      setError(e as ApiError);
    }
    await load();
  }

  async function remove(tag: TagSummary) {
    setError(null);
    try {
      await tagDelete(tag.id);
      setDeleting(null);
      onChanged();
    } catch (e) {
      setError(e as ApiError);
    }
    await load();
  }

  return (
    <Dialog
      title="Nhãn"
      onClose={onClose}
      footer={
        <>
          <span className="gap" />
          <button type="button" className="primary" onClick={onClose}>
            Xong
          </button>
        </>
      }
    >
      <p className="lead">Sửa tên ngay tại chỗ, mọi Sách có Nhãn đó đổi theo. Xóa Nhãn chỉ gỡ Nhãn, Sách giữ nguyên.</p>
      {error && <Alert message={error.message} />}
      {tags?.length === 0 && <p className="muted">Chưa có Nhãn nào.</p>}
      <ul className="tag-rows">
        {tags?.map((tag) =>
          deleting?.id === tag.id ? (
            <li key={tag.id} className="tag-row confirm">
              <span>
                Xóa Nhãn "{tag.name}"? {tag.book_count} Sách được gỡ Nhãn này, Sách giữ nguyên.
              </span>
              <button type="button" className="small" onClick={() => setDeleting(null)}>
                Hủy
              </button>
              <button type="button" className="small danger" onClick={() => remove(tag)}>
                Xóa
              </button>
            </li>
          ) : (
            <li key={`${tag.id}:${generation}`} className="tag-row">
              <input
                className="inline"
                defaultValue={tag.name}
                aria-label={`Tên Nhãn ${tag.name}`}
                onBlur={(e) => rename(tag, e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              />
              <small>{tag.book_count} Sách</small>
              <button type="button" className="ib" aria-label={`Xóa Nhãn ${tag.name}`} onClick={() => setDeleting(tag)}>
                <Icon name="trash" />
              </button>
            </li>
          ),
        )}
      </ul>
    </Dialog>
  );
}
