# Data Visual Lab

Plataforma de simulaciones visuales e interactivas para la asignatura *Adquisición, Gestión y Gobernanza de Datos*
(Especialización en Ciencia de Datos). La pantalla inicial es una **biblioteca de simulaciones**.

| Simulación | Estado |
|---|---|
| Batch vs. Stream Processing (Batch, Microbatch, Streaming, ventanas, garantías de entrega) | **Disponible** |
| ETL vs. ELT · Calidad e integridad de datos · Integración vs. federación · Arquitectura Medallion · Change Data Capture · Data Warehouse vs. Data Lake vs. Lakehouse · Data Lineage · Data Governance · Master Data Management · DataOps y observabilidad | Planificadas: **no implementadas** |

Todo lo que se ve —paquetes, código resaltado, explicaciones, métricas y gráficas— se deriva de un motor de eventos
discretos determinístico. No hay backend, IA ni peticiones a red externa. Resolución recomendada para proyectar:
1920×1080 o superior; el diagrama es legible desde 1280×720 (maquetación compacta).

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
| `npm test` | Pruebas unitarias y de integración (Vitest, 159) |
| `npm run e2e` | Pruebas de extremo a extremo, resoluciones y accesibilidad (Playwright; 229 por navegador). Incluye Firefox, que no arranca en el equipo de desarrollo |
| `npx playwright test --project=chromium --project=webkit` | La misma batería en los dos navegadores verificados |
| `npm run bench` | Benchmark del motor |
| `node scripts/capturas.mjs` | Regenera las capturas de `docs/capturas/` (requiere `npm run dev` activo) |

La primera vez que se ejecute Playwright en otro equipo: `npx playwright install chromium webkit`.

## Atajos de teclado

| Tecla | Acción |
|---|---|
| `Espacio` | Reproducir / pausar (con un botón enfocado, lo activa) |
| `←` `→` | Retroceder / avanzar una operación |
| `R` | Reiniciar el capítulo |
| `F` | Pantalla completa |
| `C` | Mostrar / ocultar código |
| `M` | Mostrar / ocultar métricas |
| `G` | Modo guiado (pausas con pregunta; no disponible en evaluación) |
| `D` | Panel del docente (modos Exploración y Laboratorio) |
| `P` | Alternar Presentación / Exploración |
| `1`–`4` | Nivel de profundidad |
| `Esc` | Cerrar inspector / paneles |

## Documentación

- [Arquitectura y contratos de extensión](docs/arquitectura.md)
- [Estándar de desarrollo de simuladores](docs/simulation-development-standard.md) y [plantilla de especificación](docs/plantilla-especificacion-simulador.md)
- [Guía del docente](docs/guia-docente.md)
- [Glosario](docs/glosario.md)
- [Motor de simulación](docs/motor-de-simulacion.md) y [escenarios](docs/escenarios.md)
- [Pruebas y matriz de cierre](docs/pruebas.md)
- [Benchmarks](docs/benchmarks.md)
- [Registro de hallazgos de la Fase 2](docs/registro-hallazgos-fase-2.md) (incluye el informe de QA adversarial)
- [Registro de hallazgos de la Fase 2.1](docs/registro-hallazgos-fase-2-1.md) (cierre técnico y segunda revisión independiente)
- [Registro de hallazgos de la Fase 2.2](docs/registro-hallazgos-fase-2-2.md) (extracción del núcleo compartido)
- [Núcleo compartido y guía para incorporar un simulador](docs/nucleo-compartido.md)
- [Limitaciones y evolución](docs/limitaciones-y-evolucion.md)
- [Revisiones de la Fase 1](docs/revisiones.md) (histórico)
- Capturas: `docs/capturas/`

Navegadores: verificada con Playwright en Chromium y WebKit. Firefox no se ha probado (el navegador de pruebas no arranca en el equipo de desarrollo).
