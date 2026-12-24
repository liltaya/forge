import '@fontsource-variable/big-shoulders';
import '@fontsource-variable/instrument-sans/wdth.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/base.css';
import './styles/overview.css';
import './styles/screens.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
