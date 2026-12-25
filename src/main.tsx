// Font đóng gói kèm app, vì app không dùng mạng. Mỗi font có sẵn bộ chữ tiếng Việt.
import '@fontsource-variable/literata';
import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import './ui/styles.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';

const root = createRoot(document.getElementById('root')!);
if (import.meta.env.VITE_THU_PDF === '1') {
  // Trang đo của ticket 06. Bản phát hành không có biến này nên không chứa trang đo.
  void import('./ui/thu/ThuPdf').then(({ ThuPdf }) => root.render(<ThuPdf />));
} else {
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
