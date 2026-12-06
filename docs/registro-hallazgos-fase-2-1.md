# Registro de hallazgos — Fase 2.1 (cierre técnico)

Fecha: 6 de diciembre de 2026. Commit inicial de la fase: `e7d5d05`. Este registro continúa
[registro-hallazgos-fase-2.md](registro-hallazgos-fase-2.md): clasifica los hallazgos que quedaron abiertos y añade los
de la **segunda revisión independiente** (cinco revisores sin permiso de modificación, sobre el commit `ec84d6d`).

Categorías:

- **Corregido y verificado**: cambio aplicado y cubierto por una prueba automática que reproduce el hallazgo.
- **Corregido, pendiente de revisión independiente**: cambio aplicado y probado por el implementador **después** de la
  segunda revisión; ningún revisor lo ha vuelto a examinar.
- **Diferido justificadamente**, **No reproducible**, **Bloqueado**, **Limitación aceptada**.

Una prueba aprobada no cierra por sí sola un hallazgo: los estados «verificado» indican además inspección de capturas
o medición directa.

## Baseline (antes de modificar)

| Verificación | Resultado en `e7d5d05` |
|---|---|
| `tsc --noEmit` | Sin errores |
| Vitest | 123 de 123 |
| Playwright | 65 de 65, solo Chromium |
| Firefox y WebKit | No instalados |
| axe-core | No instalado |
| Texto del diagrama a 1280×720 con métricas | ≈ 3 px (UX-01) |

## Hallazgos abiertos de la Fase 2

| Id | Hallazgo | Estado | Evidencia |
|---|---|---|---|
| UX-01 | Diagrama ilegible a 720p y 768p | **Corregido y verificado** | Lienzo adaptable (`FitSvg`) y maquetación compacta. `e2e/legibility.spec.ts`: 13 capítulos × 3 modos, rótulos ≥ 14 px y texto secundario ≥ 12 px efectivos, sin solapes; capturas revisadas |
| UX-06 | El control de tipografía no afectaba al diagrama | **Corregido y verificado** | El lienzo multiplica su unidad por la escala del usuario; `legibility.spec.ts` (fuente máxima) |
| UX-07 | En 4K solo escalaba el diagrama | **Corregido y verificado** | Escala de interfaz por ventana (`useViewportScale`); `layout.spec.ts` a 2560×1440 y 3840×2160 |
| UX-10 | Botones solo con icono en ventanas estrechas | **Limitación aceptada** | El texto ya no se oculta con `display: none` (sigue en el árbol de accesibilidad) y hay descripción emergente; no hay rótulo visible |
| UX-11 | Fichas de evento inalcanzables por teclado | **Corregido, pendiente de revisión independiente** | Foco itinerante: una parada de tabulador, flechas entre fichas, Intro o Espacio abre el inspector. `review2.spec.ts` (FE2-03) |
| UX-12 | Estructura semántica pobre | **Diferido justificadamente** | Regiones con nombre y foco añadidos; `aria-labelledby` de pestañas y enlace de salto siguen pendientes. Requiere prueba con lector de pantalla |
| UX-13 | Texto que cruza su caja | **Corregido y verificado** | `legibility.spec.ts` comprueba cada texto contra su caja en 100 estados |
| UX-14 | Objetivos pequeños | **Corregido y verificado** (parcial) | axe `target-size` sin infracciones en 33 vistas; los divisores de 5 px se manejan también con teclado |
| PED-04 | No hay evidencia de aprendizaje | **Limitación aceptada** | Sin backend no hay registro; declarado en la guía docente |
| PED-06 | Los niveles filtran, no reescriben | **Diferido justificadamente** | Exige redacción nueva de 13 capítulos; no afecta a la corrección técnica |
| PED-13 | Terminología no uniforme | **Diferido justificadamente** | Glosario bilingüe como referencia única; uniformar textos es trabajo editorial |
| FP-02 | Arrastre hacia atrás pierde fotogramas | **Limitación aceptada** hasta 3 000 eventos | Producción: 0 fotogramas > 33 ms hasta 1 500 eventos; 9 de 120 con 3 000 (peor 43 ms). Causa: `structuredClone` del punto de control |
| FP-03 | Trabajo O(N) duplicado por fotograma | **Corregido y verificado** | Métricas calculadas una vez por cursor; el revisor confirmó la caché (FP2-05) |
| FP-05 | `Controls` sin selector | **Limitación aceptada** | ≈ 2 % del tiempo; sin tareas largas |
| FP-07 | `Math.max(...)` sobre series | **Corregido y verificado** | Bucle sin expandir argumentos; 10 000 eventos sin error |
| QA-04 | El deslizador de capacidad no conserva el valor | **Limitación aceptada** | La capacidad se convierte a milisegundos enteros por evento; se muestra el valor efectivo |
| QA-06 | La gráfica desaparece en ventanas pequeñas | **Corregido y verificado** (mitigado) | Altura fija del escenario y documento desplazable; `review2.spec.ts` (FE2-01) comprueba que el lienzo no oscila |
| QA-09 | Tabla y gráfica difieren a mitad de un instante | **Limitación aceptada** | La serie guarda el valor final de cada instante |
| QA-10 | Velocidad efectiva obsoleta tras saltar en pausa | **Corregido, pendiente de revisión independiente** | Se reinician los contadores al saltar |
| DE-04 | Microbatch dominaba a Batch por construcción | **Corregido y verificado** | Mismo costo por registro; variante «mismo costo»; `tests/phase2.test.ts` |
| DE-06 | «Proceso» de un lote es la duración del lote | **Limitación aceptada** (simplificación declarada) | Nota bajo la tabla de métricas, descripciones emergentes y documentación |
| ARQ-02, ARQ-07 | Hoja de estilos global | **Corregido y verificado** | Capas base / armazón / módulo bajo `.bvs`; `tests/extensibility.test.ts` |
| ARQ-03 | Clave de preferencias sin módulo | **Corregido y verificado** | `dvl:batch-vs-streaming:settings:v1` |
| ARQ-04 | `Prio` en el núcleo compartido | **Corregido y verificado** | `engine/prio.ts` |
| ARQ-05 | Glosario compartido conoce los módulos | **Limitación aceptada** | Fuente única de terminología |
| ARQ-06 | Desmontar no pausaba | **Corregido y verificado** (Fase 2) | `library.spec.ts` |
| ARQ-08, ARQ-09, ARQ-10 | Duplicados, aserciones, `player.ts` extenso | **Diferido justificadamente** | No impiden un segundo módulo |
| ARQ-11 | Contratos implícitos de `ReplayHistory` | **Diferido justificadamente** (parcial) | Documentado y ejercitado por el módulo de prueba |

## Segunda revisión independiente

### Ingeniería de datos

| Id | Sev. | Hallazgo | Estado |
|---|---|---|---|
| DE2-01 | Alto | El reintento de un lote tras confirmación perdida se rotulaba como duplicación | **Corregido, pendiente de revisión independiente**: el lote reescribe su pre-commit sin duplicar; `tests/engine.test.ts` |
| DE2-02 | Medio | En ventanas deslizantes un tardío para una ventana y válido para otra se contaba como tardío total | **Corregido, pendiente de revisión independiente**: tardío parcial; `tests/phase2.test.ts` |
| DE2-03, DE2-04 | Medio | Simplificaciones de latencia y throughput de lotes sin declarar del todo | **Corregido** (nota en la interfaz y documentación) |
| DE2-05 | Medio | La lectura del resultado ignoraba incidentes inyectados | **Corregido, pendiente de revisión independiente** |
| DE2-06 a DE2-08 | Bajo | Documentación desalineada con los escenarios | **Corregido** |
| — | Bajo | Pregunta 7 («100 ms») y exactly-once explicado como «upsert» | **Diferido justificadamente**: redacción, sin efecto en el motor |

### Frontend y accesibilidad

| Id | Sev. | Hallazgo | Estado |
|---|---|---|---|
| FE2-01 | Alto | El lienzo oscilaba de tamaño en ventanas pequeñas (zoom 200 %) | **Corregido, pendiente de revisión independiente** |
| FE2-02 | Alto | Fuera de compacto el texto bajaba de 12 px con varios paneles | **Corregido, pendiente de revisión independiente**: una unidad nunca mide menos de 1 px |
| FE2-03 | Medio | = UX-11 | Ver arriba |
| FE2-04 | Medio | Las flechas movían la simulación con una región desplazable enfocada | **Corregido, pendiente de revisión independiente** |
| FE2-05, FE2-06 | Medio | Foco perdido al abrir o cerrar superposiciones; varias a la vez | **Corregido, pendiente de revisión independiente**: una a la vez, foco al panel y de vuelta |
| FE2-07 | Medio | La lista del glosario no se alcanzaba con Tab | **Corregido, pendiente de revisión independiente** |
| FE2-08 | Bajo | Foco de la tarjeta de pregunta en evaluación | **Diferido justificadamente** |
| FE2-09 a FE2-11 | Bajo | Texto oculto con `display: none`, `.field` en la hoja equivocada, plurales | **Corregido** |
| FE2-12 | Bajo | Mejoras de anuncio para lectores de pantalla | **Diferido justificadamente**: requiere lector real |

### Rendimiento

| Id | Hallazgo | Estado |
|---|---|---|
| FP2-01, FP2-02 | El benchmark medía una traza distinta tras cambiar un parámetro y el heap sin recolección | **Corregido**: script reordenado y resultados regenerados |
| FP2-03 | El panel de código volvía a resaltar todas las líneas en cada fotograma | **Corregido, pendiente de revisión independiente** (`memo`) |
| FP2-04 | Puntos de control más densos | **Diferido justificadamente**: sin beneficio medido bajo el tope |
| FP2-05 a FP2-09 | Caché de métricas correcta, sin cascadas, memoria estable, FP-02 y FP-05 aceptables | Sin acción |

### Arquitectura

| Id | Sev. | Hallazgo | Estado |
|---|---|---|---|
| ARQ2-01 | Alto | No existe un armazón de simulador reutilizable: cabecera, controles, modos y bucle de reproducción están en el módulo | **Diferido justificadamente**: decisión (extraer o copiar) que debe tomarse antes de escribir ETL vs. ELT |
| ARQ2-02, ARQ2-03, ARQ2-07 | Medio | Regla global fuera de capa, catálogo no inyectable en la biblioteca, el módulo no recibía sus metadatos | **Corregido** (`tests/extensibility.test.ts`) |
| ARQ2-04 a ARQ2-06 | Bajo | Prueba de estilos débil, convención de `window.__dvl`, documentación | **Corregido** |
| ARQ2-08, ARQ2-09 | Bajo | Mejoras de tipos | **Diferido justificadamente** |

### QA adversarial

| Id | Sev. | Hallazgo | Estado |
|---|---|---|---|
| QA2-01 | Alto | En un perfil limpio a 720p avanzar de capítulo tapaba el diagrama con paneles | **Corregido, pendiente de revisión independiente** (`review2.spec.ts`, tres resoluciones) |
| QA2-02 | Alto | La gráfica «Buffer interno» no coincidía con la tabla en Batch | **Corregido, pendiente de revisión independiente** |
| QA2-03 | Medio | «lag» con dos definiciones | **Corregido, pendiente de revisión independiente**: una sola (fin − commit) |
| QA2-04 | Medio | Diagrama recortado con el panel docente a 1600×860 | **Corregido, pendiente de revisión independiente**: panel superpuesto por debajo de 2300 px |
| QA2-06 | Medio | Atajos activos con el diálogo de evaluación abierto | **Corregido, pendiente de revisión independiente** |
| QA2-07, QA2-08, QA2-14 | Bajo | Detalle tapado, fichas no declaradas («+N más»), paneles simultáneos | **Corregido, pendiente de revisión independiente** |
| QA2-05, QA2-10, QA2-11 | Bajo | Otra pestaña sale de evaluación; glosario de la biblioteca; código en blanco | **Limitación aceptada** (modelo de amenazas en limitaciones) |
| QA2-09, QA2-12 | Bajo | Tabla y gráfica a mitad de instante; incidente a mitad de instante | **Limitación aceptada** |
| QA2-13 | Bajo | Valor pendiente del deslizador perdido al cambiar de pestaña | **Corregido**; «3009 (máx. 3000)» y carrera de 180 ms: **Diferido justificadamente** |

Sin fallos encontrados en determinismo, redimensionado ni en el candado de evaluación desde la interfaz.

## Hallazgo propio durante la regresión

- En WebKit un clic no enfoca los botones: con el foco fuera del diálogo de evaluación, Esc dejó de cerrarlo tras la
  corrección de QA2-06. **Corregido y verificado**: los diálogos atienden Esc y Tab aunque el foco esté fuera
  (`e2e/evaluation.spec.ts` en WebKit).

## Bloqueado

- **Firefox**: Playwright instaló el navegador, pero no arranca en este equipo (`spawn UNKNOWN`, error de ensamblado
  lado a lado de `mozglue`). No se ejecutó ninguna prueba en Firefox. Requiere otro equipo o reparar los componentes
  de Visual C++ del sistema, que es configuración del sistema y está fuera de lo autorizado.
