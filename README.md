# Data Visual Lab — Batch vs. Stream Processing

Simulación visual e interactiva para explicar en clase las diferencias entre Batch, Microbatch y Stream Processing. Pensada para proyectarse a 1920×1080 en la asignatura *Adquisición, Gestión y Gobernanza de Datos* (Especialización en Ciencia de Datos).

Todo lo que se ve —paquetes, código resaltado, explicaciones, métricas y gráficas— se deriva de un único motor de eventos discretos determinístico. No hay backend, IA ni peticiones a red externa.

## Requisitos

- Node.js 20 o superior y npm.

## Instalación y ejecución

```powershell
npm install
```

```powershell
npm run dev
```

Abrir http://localhost:5173. Para clase se recomienda pantalla completa (tecla `F`).

Versión estática (se puede servir desde cualquier carpeta o abrir con un servidor de archivos):

```powershell
npm run build
```

```powershell
npm run preview
```

## Pruebas

| Comando | Qué ejecuta |
|---|---|
| `npm run typecheck` | Verificación de tipos (TypeScript estricto) |
| `npm test` | Pruebas unitarias del motor (Vitest) |
| `npm run e2e` | Pruebas de extremo a extremo (Playwright, Chromium) |
| `node scripts/capturas.mjs` | Regenera las capturas de `docs/capturas/` (requiere `npm run dev` activo) |

La primera vez que se ejecute Playwright en otro equipo: `npx playwright install chromium`.

## Atajos de teclado

| Tecla | Acción |
|---|---|
| `Espacio` | Reproducir / pausar |
| `←` `→` | Retroceder / avanzar una operación |
| `R` | Reiniciar el capítulo |
| `F` | Pantalla completa |
| `C` | Mostrar / ocultar código |
| `M` | Mostrar / ocultar métricas |
| `G` | Modo guiado (pausas con pregunta) |
| `D` | Panel del docente |
| `P` | Modo presentación |
| `1`–`4` | Nivel de profundidad |
| `Esc` | Cerrar inspector / paneles |

## Documentación

- [Arquitectura](docs/arquitectura.md)
- [Motor de simulación](docs/motor-de-simulacion.md)
- [Guía del docente y capítulos](docs/guia-docente.md)
- [Escenarios](docs/escenarios.md)
- [Pruebas](docs/pruebas.md)
- [Resultados de las revisiones](docs/revisiones.md)
- [Limitaciones y evolución](docs/limitaciones-y-evolucion.md)
- Capturas: `docs/capturas/`
