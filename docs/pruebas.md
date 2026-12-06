# Pruebas

## Cómo ejecutarlas

```powershell
npm run typecheck
```

```powershell
npm test
```

```powershell
npm run e2e
```

```powershell
npm run bench
```

`npm run e2e` levanta el servidor de desarrollo si no está activo (puerto 5173). El benchmark de interfaz
(`node scripts/bench-ui.mjs <etiqueta>`) y las capturas (`node scripts/capturas.mjs`,
`node scripts/captura-biblioteca.mjs`) requieren el servidor de desarrollo activo.

## Matriz de pruebas (cierre de la Fase 2)

| Tipo (§17) | Herramienta y archivo | Casos | Estado |
|---|---|---|---|
| Verificación de tipos | `tsc --noEmit` (estricto) | — | **Ejecutada: sin errores** |
| Unitarias del motor | Vitest · `tests/engine.test.ts` | 54 | **Ejecutada: 54/54** |
| Integración (escenarios, neutralidad, contrapresión, ventanas en el pipeline, rebalanceo, semánticas) y regresión de la revisión | Vitest · `tests/phase2.test.ts` | 51 | **Ejecutada: 51/51** |
| Plataforma (catálogo, rutas, historial genérico, glosario, narrativa) | Vitest · `tests/platform.test.ts` | 18 | **Ejecutada: 18/18** |
| End-to-end (flujo de la simulación) | Playwright · `e2e/app.spec.ts` | 12 | **Ejecutada: 12/12** (Chromium) |
| End-to-end (biblioteca y rutas) | Playwright · `e2e/library.spec.ts` | 5 | **Ejecutada: 5/5** (Chromium) |
| End-to-end (modos, evaluación, tiempo, pestañas, paneles, teclado) | Playwright · `e2e/phase2.spec.ts` | 18 | **Ejecutada: 18/18** (Chromium) |
| Resoluciones (5 × 4 estados; sin desborde ni solapes; capturas) | Playwright · `e2e/layout.spec.ts` | 20 | **Ejecutada: 20/20** (Chromium) |
| Accesibilidad automatizada (comprobaciones propias) | Playwright · `e2e/a11y.spec.ts` | 10 | **Ejecutada: 10/10** (Chromium) |
| Accesibilidad con axe-core | — | — | **No ejecutada**: axe-core no está instalado (instalarlo requiere autorización) |
| Rendimiento del motor | Vitest bench · `bench/engine.bench.ts` | 100 a 10 000 eventos | **Ejecutada**; ver [benchmarks.md](benchmarks.md) |
| Rendimiento de la interfaz | `scripts/bench-ui.mjs`, `scripts/perfil-ui.mjs` | 100 a 10 000 eventos | **Ejecutada** antes de las correcciones de la revisión; repetida por un revisor independiente. No repetida después |
| Compatibilidad Chromium | Playwright | 65 | **Ejecutada: 65/65** |
| Compatibilidad Firefox | — | — | **No ejecutada**: navegador no instalado en Playwright |
| Compatibilidad WebKit | — | — | **No ejecutada**: navegador no instalado en Playwright |
| Build de producción | `npm run build` | — | **Ejecutada: correcta** (HTML 0,7 kB; CSS 36,9 kB; JS 238 kB + 213 kB diferidos) |
| CSP | Inspección de `dist/index.html` y del paquete | — | **Ejecutada**: meta CSP presente, sin scripts ni estilos en línea, sin `__dvl`. Carga en Chromium de la compilación final (biblioteca → simulación → reproducir → evaluación): 0 errores de consola, 0 peticiones externas, `window.__dvl` indefinido |
| Auditoría de dependencias | `npm audit` | — | **Ejecutada: 0 vulnerabilidades** (5 de diciembre de 2026) |
| Capturas | `scripts/capturas.mjs`, `captura-biblioteca.mjs`, `layout.spec.ts` | 44 imágenes | **Regeneradas y revisadas visualmente** (muestra; ver abajo) |

Totales: **123 pruebas unitarias y de integración** y **65 de extremo a extremo**, todas aprobadas en la última
ejecución.

Aprobar estas pruebas no demuestra la corrección conceptual del modelo: las revisiones independientes encontraron
defectos que las pruebas existentes no detectaban (ver [registro-hallazgos-fase-2.md](registro-hallazgos-fase-2.md)).

## Qué cubre cada grupo

### Motor (`tests/engine.test.ts`)

Los 20 puntos de la especificación inicial: misma secuencia de eventos para todas las arquitecturas, agregado final,
disparo y composición de lotes, latencia de Streaming, métricas derivadas del estado, independencia de la velocidad,
retroceso exacto, conservación y trazabilidad, deduplicación, incidentes que no alteran el pasado, ventanas y tardíos,
garantías de entrega, sincronización con el código y series de las gráficas.

### Fase 2 (`tests/phase2.test.ts`)

- **Neutralidad**: escenarios donde gana Streaming, donde gana Microbatch, donde Batch tiene mayor throughput y donde
  ambas se saturan; misma entrada en todas las variantes.
- **Contrapresión**: bloqueo sin pérdida silenciosa, descarte contabilizado, conservación.
- **Ventanas en el pipeline**, fusión de sesiones, retractación.
- **Consumidores, particiones y rebalanceo**.
- **Semánticas de entrega** ante fallos combinados.
- **Regresión de la revisión independiente** (12 casos): DE-01, DE-02, DE-03, DE-07, DS-01, DS-02, DS-03, DS-04, DS-06, QA-05, QA-11.

### Extremo a extremo

Cada prueba falla si aparece un error en la consola. Además de los flujos de la Fase 1: cuatro modos con conservación
del estado, candado de evaluación (interfaz y almacén, con y sin código, recarga, casos, objetivo, variantes, glosario),
modalidades de reproducción, pestañas y divisores con teclado, Espacio sobre el control enfocado, selector de capítulo
con flechas, pausa al volver a la biblioteca, glosario, narrativa, lectura del resultado.

### Accesibilidad automatizada (`e2e/a11y.spec.ts`)

Nombres accesibles, roles, etiquetas de formularios, contraste de texto HTML (4,5:1), foco visible, movimiento reducido,
estado no comunicado solo con color. **No cubre**: contraste de texto dentro del SVG (lo midió el revisor de
accesibilidad: ≥ 5,4:1), lectores de pantalla reales.

## Revisión visual de capturas

Revisadas tras regenerarlas: `06b-carga-sostenida`, `10-event-time`, `15-pregunta`, `biblioteca-1920x1080`,
`resoluciones/1280x720-todos-los-paneles` y `resoluciones/1366x768-base`. Resultado: composición correcta a 1920×1080
(sin solapes ni recortes; las planificadas se rotulan «no disponible»); a 1280×720 y 1366×768 con métricas el diagrama
queda demasiado pequeño para leerse (limitación documentada, UX-01). El resto de capturas se generó sin errores, pero no se inspeccionó una por una
en esta última pasada.

## Comprobaciones manuales no realizadas

Lector de pantalla real, zoom real del navegador al 200 %, alto contraste de Windows, simulación de daltonismo,
pantalla 4K física, proyector de aula, equipos de gama baja.
