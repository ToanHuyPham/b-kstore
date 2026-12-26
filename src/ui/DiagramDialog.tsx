import type { Diagram } from '../edit/diagram';
import { toSvg } from './DiagramArt';
import { DiagramBoard, useDiagram } from './DiagramBoard';
import { DrawingDialog, type DrawingProps } from './DrawingDialog';

/** Vẽ một Sơ đồ nằm trong Bài viết. Cùng khung vẽ với Sơ đồ là một Tài liệu riêng. */
export function DiagramDialog({ start, ...rest }: DrawingProps & { start: Diagram }) {
  const history = useDiagram(() => start);
  return (
    <DrawingDialog {...rest} title="Sơ đồ" size="diagram" changed={history.canUndo} empty={history.now.nodes.length === 0} svg={() => toSvg(history.now)}>
      <DiagramBoard history={history} />
    </DrawingDialog>
  );
}
