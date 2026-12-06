import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { usePlayer } from '../stores/player';
import '../styles/app.css';
import { App } from './App';

// Punto de acceso para pruebas end-to-end y depuración; no se incluye en el build de producción.
// Gancho de inspección: solo en desarrollo o en la compilación de benchmark (VITE_DVL_BENCH=1), nunca en la de distribución.
if (import.meta.env.DEV || import.meta.env.VITE_DVL_BENCH === '1') (window as unknown as { __dvl: typeof usePlayer }).__dvl = usePlayer;

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
