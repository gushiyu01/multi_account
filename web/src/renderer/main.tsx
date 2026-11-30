import React from 'react';
import ReactDOM from 'react-dom/client';
import { installAndroidAPI } from './android';
import './styles.css';

installAndroidAPI();
void import('./App').then(({ default: App }) => {
  ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
});
