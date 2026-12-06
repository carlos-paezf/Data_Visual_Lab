import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { usePlayer } from '../stores/player';
import '../styles/app.css';
import { App } from './App';

// Punto de acceso para pruebas end-to-end y depuración; no se incluye en el build de producción.
if (import.meta.env.DEV) (window as unknown as { __dvl: typeof usePlayer }).__dvl = usePlayer;

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
