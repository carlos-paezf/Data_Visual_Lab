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

## Matriz de pruebas (cierre de la Fase 2.1)

Última ejecución: 6 de diciembre de 2026, Windows 11, Playwright 1.65.

| Tipo | Herramienta y archivo | Casos | Estado |
|---|---|---|---|
| Verificación de tipos | `tsc -b --noEmit` (estricto) | — | **Ejecutada: sin errores** |
| Unitarias del motor | Vitest · `tests/engine.test.ts` | 54 | **54/54** |
| Integración y regresión de revisiones | Vitest · `tests/phase2.test.ts` | 53 | **53/53** |
| Plataforma | Vitest · `tests/platform.test.ts` | 18 | **18/18** |
| Extensibilidad (módulo mínimo no visible, estilos por capas) | Vitest · `tests/extensibility.test.ts` | 8 | **8/8** |
| Flujo de la simulación | Playwright · `e2e/app.spec.ts` | 12 | Chromium y WebKit |
| Biblioteca y rutas | `e2e/library.spec.ts` | 5 | Chromium y WebKit |
| Modos, tiempo, pestañas, paneles, teclado | `e2e/phase2.spec.ts` | 18 | Chromium y WebKit |
| Modo evaluación en uso ordinario | `e2e/evaluation.spec.ts` | 3 | Chromium y WebKit |
| Resoluciones (5 × 4 estados) | `e2e/layout.spec.ts` | 20 | Chromium y WebKit |
| Legibilidad efectiva (13 capítulos × 3 modos, 720p, 768p y 1080p; tamaño medido del texto, solapes, recortes, cambio de resolución) | `e2e/legibility.spec.ts` | 100 | Chromium y WebKit |
| Accesibilidad, comprobaciones propias | `e2e/a11y.spec.ts` | 10 | Chromium y WebKit |
| Accesibilidad con axe-core (WCAG 2.0/2.1/2.2 A y AA) | `e2e/axe.spec.ts` | 33 | Chromium y WebKit: **0 infracciones** |
| Regresión de la segunda revisión | `e2e/review2.spec.ts` | 15 | Chromium y WebKit |
| Rendimiento del motor | `npm run bench` | 100 a 10 000 eventos | **Ejecutada**; ver [benchmarks.md](benchmarks.md) |
| Rendimiento de la interfaz (producción) | `scripts/bench-ui.mjs` | 100 a 10 000 eventos | **Ejecutada** tras las correcciones del revisor de rendimiento |
| Build de producción y CSP | `npm run build`, inspección de `dist/` | — | Ver «Compilación» |
| Auditoría de dependencias | `npm audit` | — | Ver «Compilación» |

### Resultados por navegador

| Navegador | Pruebas | Resultado |
|---|---:|---|
| Chromium | 216 | **216 de 216** |
| WebKit | 216 | **216 de 216** |
| Firefox | 216 | **Bloqueado, no ejecutado**: el navegador se instaló pero no arranca en este equipo (`spawn UNKNOWN`; error de ensamblado lado a lado de `mozglue`). No hay ningún resultado de Firefox |

Totales: **133 pruebas unitarias y de integración** y **216 de extremo a extremo por navegador**.

Aprobar estas pruebas no demuestra la corrección conceptual del modelo ni la conformidad con WCAG: la segunda revisión
independiente encontró defectos que la suite no detectaba (ver
[registro-hallazgos-fase-2-1.md](registro-hallazgos-fase-2-1.md)).

### Compilación

- `npm run build`: correcta (HTML 0,7 kB; CSS 8,8 kB + 30,4 kB; JS 238,9 kB + 225,3 kB diferidos).
- CSP: meta presente, sin scripts ni estilos en línea, sin `__dvl` en el paquete. Carga de la compilación en
  Chromium y WebKit (biblioteca → simulación → reproducir → diálogo de evaluación): 0 errores de consola, 0 peticiones
  externas, `window.__dvl` indefinido.
- `npm audit`: 0 vulnerabilidades (6 de diciembre de 2026).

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

### Accesibilidad automatizada

`e2e/a11y.spec.ts`: nombres accesibles, roles, etiquetas, contraste de texto HTML (4,5:1), foco visible, movimiento
reducido, estado no comunicado solo con color.

`e2e/axe.spec.ts`: axe-core con las etiquetas `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` y `wcag22aa` en 16 vistas
(biblioteca, glosario, presentación, exploración, laboratorio, evaluación, inspector, panel de código, métricas, menú
de preguntas, panel del docente con sus pestañas, detalle de componente, ventanas) a 1920×1080 y 1280×720, más el
estado inicial. Sin infracciones. WCAG 2.2 AA es el **objetivo**; no se afirma conformidad: axe solo detecta una parte
de los criterios.

## Revisión visual de capturas

Regeneradas el 6 de diciembre de 2026 y revisadas en hojas de contacto:

- `docs/capturas/720p/presentacion-cap-NN.png` y `docs/capturas/modos/720p/{exploracion,laboratorio}-cap-NN.jpg`:
  13 capítulos en 1280×720.
- `docs/capturas/modos/1080p/{presentacion,exploracion,laboratorio}-cap-NN.jpg`: 13 capítulos en 1920×1080.
- `docs/capturas/resoluciones/`: cinco resoluciones × tres estados. `docs/capturas/*.png`: recorrido documental.

Resultado: sin solapes ni textos recortados en los 78 estados; cada captura corresponde a su capítulo. Observaciones:
en presentación a 720p el capítulo 12 (ocho casos) se desplaza verticalmente; a 1080p sus tarjetas se ampliaron tras
la revisión porque dejaban media pantalla vacía. Con el panel del docente abierto por debajo de 2300 px de ancho el
panel se superpone a la parte izquierda del diagrama (se cierra con Esc).

## Verificaciones manuales pendientes

No realizadas; ninguna puede sustituirse por las pruebas automáticas:

- Lector de pantalla real (NVDA, JAWS, VoiceOver): orden de lectura, anuncios de la región viva, pestañas.
- Zoom real del navegador al 200 % y 400 % (se probó una ventana equivalente de 640×360, no el zoom).
- Modo de alto contraste de Windows (`forced-colors`) y simulación de daltonismo.
- Uso táctil y control por voz.
- Pantalla 4K física, proyector de aula y equipos de gama baja.
- Firefox (bloqueado) y Safari real (WebKit de Playwright no es Safari).
