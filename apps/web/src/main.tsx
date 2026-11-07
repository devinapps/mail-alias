import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// PLAN-6/TK-24, SPEC-5/R-18: áp lang và data-theme đã lưu trước khi dựng App.
import './ui/preferences';
import { App } from './App';
import './styles/tokens.css';
import './styles/base.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Thiếu phần tử #root trong index.html');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
