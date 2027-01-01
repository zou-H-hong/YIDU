import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/paper.css';
import './styles/global.css';
import './styles/reading.css';
import './styles/cards.css';

import {installFont} from './reader/readerFonts';

for(const font of ['song','hei','wenkai'] as const)installFont(document,font);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
