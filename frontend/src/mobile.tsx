import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { PhoneAction } from './shared/PhoneAction';
import { SyncAction } from './mobile/SyncAction';
import { call, installMobile } from './mobile/transport';
import './styles.css';
import './family-shell.css';
import './family-album.css';
import './family-viewer.css';
import './mobile/sync.css';

installMobile();
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PhoneAction.Provider value={{ Action: SyncAction, switchApp: () => void call('switch') }}>
      <App />
    </PhoneAction.Provider>
  </React.StrictMode>,
);
