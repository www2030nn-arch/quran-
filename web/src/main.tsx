import React from 'react';
import {createRoot} from 'react-dom/client';
import designCss from './design-mobile.css';
import {App} from './App';

const style = document.createElement('style');
style.textContent = designCss;
document.head.appendChild(style);

const rootEl = document.getElementById('root');
if (rootEl) {
    createRoot(rootEl).render(<App />);
}
