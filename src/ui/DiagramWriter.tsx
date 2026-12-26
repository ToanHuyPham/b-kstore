import { useRef } from 'react';
import { EMPTY, fromSvg } from '../edit/diagram';
import { Alert } from './Alert';
import { toSvg } from './DiagramArt';
import { DiagramBoard, useDiagram } from './DiagramBoard';
import { MAX_TITLE } from './text';
import { useWriting, WritingTop, type WritingProps } from './writing';

/** Màn hình vẽ và sửa Sơ đồ (US-52). Tự lưu, Xong và Bỏ thay đổi giống màn hình Viết. */
export default function DiagramWriter(props: WritingProps) {
  const { session, crumb, children } = props;
  const title = useRef<HTMLInputElement>(null);
  const history = useDiagram(
    () => fromSvg(session.body) ?? EMPTY,
    () => writing.changed(),
  );
  const start = useRef(history.now);
  const edited = () => session.changed || history.now !== start.current;
  const writing = useWriting(props, {
    read: () => ({
      title: title.current?.value ?? '',
      // Sơ đồ mới chưa có khối nào thì không gửi gì, để không tạo Tài liệu trống.
      body: !edited() || (session.is_new && !history.now.nodes.length) ? null : toSvg(history.now),
      offset: null,
    }),
  });
  return (
    <main className="center lib write">
      <WritingTop
        crumb={crumb}
        writing={writing}
        isChanged={() => edited() || title.current!.value !== session.title}
        loss={session.is_new ? 'Sơ đồ này sẽ mất hẳn, không vào Thùng rác.' : 'Sơ đồ trở lại như trước khi sửa.'}
      />
      <div className="dg-screen">
        {writing.error && <Alert message={writing.error} />}
        <input ref={title} className="dg-title" aria-label="Tên Sơ đồ" placeholder="Tên Sơ đồ" maxLength={MAX_TITLE} defaultValue={session.title} onChange={writing.changed} />
        <DiagramBoard history={history} />
      </div>
      {children}
    </main>
  );
}
