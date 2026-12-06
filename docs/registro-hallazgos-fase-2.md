# Registro de hallazgos — Fase 2

Fecha: 5 de diciembre de 2026. Ocho revisores independientes (subagentes sin permiso de modificación del código)
examinaron la aplicación después de implementar la Fase 2. Quien implementó no fue el único verificador: cada hallazgo
procede de un revisor distinto y las correcciones se comprobaron con pruebas automáticas nuevas.

Estados: **Corregido** (cambio aplicado y cubierto por prueba), **Corregido sin prueba** (cambio aplicado; verificación
solo por tipos y suite existente), **Mitigado** (reducción parcial), **Documentado** (limitación aceptada y declarada),
**Pendiente** (sin acción en esta fase).

Las correcciones las aplicó el implementador; **no hubo una segunda pasada de los revisores sobre las correcciones**.

## Resumen

| Revisión | Hallazgos | Crít. | Alto | Medio | Bajo/Inf. | Corregidos | Mitigados | Documentados o pendientes |
|---|---|---|---|---|---|---|---|---|
| Ingeniería de datos (DE) | 12 | 0 | 3 | 5 | 4 | 8 | 0 | 4 |
| Sistemas distribuidos (DS) | 8 | 0 | 1 | 3 | 4 | 6 | 0 | 2 |
| Rendimiento frontend (FP) | 7 | 0 | 0 | 3 | 4 | 1 | 1 | 5 |
| UI/UX y accesibilidad (UX) | 14 | 1 | 4 | 6 | 3 | 5 | 3 | 6 |
| Pedagogía (PED) | 13 | 2 | 5 | 5 | 1 | 6 | 3 | 4 |
| Arquitectura (ARQ) | 11 | 0 | 2 | 5 | 4 | 2 | 0 | 9 |
| Seguridad (SEG) | 7 | 0 | 0 | 2 | 5 | 4 | 0 | 3 |
| QA adversarial (QA) | 11 | 0 | 1 | 3 | 7 | 6 | 0 | 5 |

## Ingeniería de datos

| Id | Sev. | Descripción | Evidencia | Componente | Recomendación | Estado |
|---|---|---|---|---|---|---|
| DE-01 | Alto | La lectura del resultado decidía por latencia media de lo publicado y contradecía al capítulo 6, que argumenta con la máxima; sesgo por eventos aún en cola | Carga sostenida: Streaming media 5,32 s / máx. 10,19 s; Batch 5,83 s / 8,32 s | `outcome.ts`, `chapters.ts` | Informar media y máxima; no declarar ganador con trabajo pendiente antiguo | **Corregido**: media y máxima, aviso cuando ordenan distinto, «latencia provisional» sin ganador. Respuesta de q6 ampliada. Pruebas DE-01 |
| DE-02 | Alto | «Mayor throughput efectivo» se derivaba de quién publica último | Escenario base sin carga: lo atribuía por alineación del planificador | `outcome.ts` | Definirlo como tasa; solo con saturación y mismo trabajo completado | **Corregido**: completados ÷ (última publicación − primera llegada); no se compara si no completaron lo mismo o si la fuente fijó el throughput. Pruebas DE-02 |
| DE-03 | Alto | Watermark global con varias particiones fabricaba tardíos | Entrada ordenada, 2 consumidores, 3 particiones: 16 de 40 descartados | `engine/windows/windows.ts` | Mínimo de los watermarks por partición | **Corregido**. Prueba DE-03. Simplificación declarada: una partición sin datos no retiene el watermark |
| DE-04 | Medio | Microbatch domina a Batch por construcción (menor costo fijo y por registro) | `scenarios/index.ts`, `params.ts` | Escenarios | Igualar costos o parámetro independiente | **Documentado** (guía docente y limitaciones). No se cambiaron los escenarios: alteraría las cifras verificadas de los capítulos |
| DE-05 | Medio | La nota del capítulo 6 atribuía la ventaja de Batch a repartir el costo fijo | `chapters.ts` | Capítulo 6 | Reescribir | **Corregido sin prueba** (texto) |
| DE-06 | Medio | La descomposición espera/proceso de Batch llama «proceso» a la duración de todo el lote; cifras del capítulo 4 inexactas | E01: 4,2 s + 0,6 s, no 4 s + 0,8 s | `state.ts`, `outcome.ts`, `chapters.ts` | Separar espera en staging, espera en el lote y servicio | **Mitigado**: la lectura dice «ejecución de su lote»; el texto del capítulo 4 ya no cita cifras erróneas. La separación en tres componentes queda **pendiente** |
| DE-07 | Medio | «X = espera + proceso» no sumaba a mitad de ejecución | t = 6 s: 1,69 ≠ 1,32 + 0,50 | `metrics.ts`, `outcome.ts` | Calcular las tres sobre los publicados | **Corregido** (`pubWaitAvg`, `pubProcAvg`). Prueba DE-07 |
| DE-08 | Medio | Detección de saturación inestable | Marcaba y dejaba de marcar a Batch | `outcome.ts` | Ventana sostenida; incluir retenidos | **Corregido sin prueba específica**: tasa de llegada de 4 s frente a capacidad y trabajo sin atender (cubierto por la prueba de saturación existente) |
| DE-09 | Bajo | «Consumer lag = backlog en offsets» | Backlog 14, lag 7 | `chapters.ts`, glosario | Precisar | **Corregido sin prueba** (texto) |
| DE-10 | Bajo | Límite de sesión inclusivo presentado como universal | `windows.ts`, glosario | Glosario | Declarar la convención | **Corregido sin prueba** (glosario); el rótulo `[inicio, fin)` del diagrama no se cambió |
| DE-11 | Bajo | «Resultado reproducible» con Event Time, demasiado fuerte | `explain.ts` | Explicación | Acotar | **Corregido sin prueba** (texto) |
| DE-12 | Bajo | «Microbatch con 5 s se comporta como Batch»; «Batch saturado» cambia dos condiciones | `chapters.ts` | Capítulos 6 y 7 | Matizar | **Corregido sin prueba** el primero; el segundo ya estaba declarado en el texto de la variante |

## Sistemas distribuidos

| Id | Sev. | Descripción | Evidencia | Componente | Recomendación | Estado |
|---|---|---|---|---|---|---|
| DS-01 | Alto | Tras un fallo del consumidor, el evento reentregado se descartaba como tardío: el destino lo contenía y la ventana no | Destino 625 000 (10 filas), ventanas 575 000 (9) | `stream.ts`, `windows.ts` | Tratar la reentrega como corrección | **Corregido**. Prueba DS-01 (at-least-once y exactly-once) |
| DS-02 | Medio | At-most-once duplicaba el efecto con «reintento de publicación» | `dupWrites = 1` | `stream.ts`, glosario | No reintentar bajo at-most-once | **Corregido**. Prueba DS-02. Glosario precisado |
| DS-03 | Medio | Incidentes solapados del mismo recurso se cancelaban | `sink_up` en 1700 con caída vigente hasta 7100 | `simulate.ts` | Contar causas activas | **Corregido**. Prueba DS-03 |
| DS-04 | Medio | Doble conteo de un evento reintentado y luego retenido | 7 contados con 6 generados | `state.ts` | Devolverlo a «generado» | **Corregido**. Prueba DS-04 |
| DS-05 | Bajo | El buffer acotado supera su límite tras un fallo (hasta +3) | Pruebas aleatorias | `state.ts` | Documentar | **Documentado** |
| DS-06 | Bajo | Estado intermedio entre `release` y `enqueue` | Backlog baja en uno durante un paso | `stream.ts`, `state.ts` | Fusionar o conservar el conteo | **Corregido**: el evento sale de «retenidos» en su `enqueue`. Prueba DS-04/06 |
| DS-07 | Bajo | El glosario decía que at-least-once «no se pierde» sin condición | 13 descartados con política de descarte | Glosario | «Una vez admitido» | **Corregido sin prueba** (texto) |
| DS-08 | Bajo | Índice de consumidor fuera de rango se redirige en silencio | `simulate.ts` | Incidentes | Validar y ajustar el texto | **Mitigado**: el catálogo lo declara; el índice se sigue ajustando al último consumidor |

Verificado sin hallazgos por el revisor: conservación en 3 000 configuraciones aleatorias, offsets monótonos, un solo
consumidor por partición, exactly-once con una fila por transacción ante fallos combinados, determinismo.

## Rendimiento frontend

| Id | Sev. | Descripción | Evidencia | Componente | Recomendación | Estado |
|---|---|---|---|---|---|---|
| FP-01 | Medio | Los «56–60 fps» en desarrollo no se reprodujeron; cobertura estrecha del benchmark | 43–53 fps en desarrollo; ≈ 60 en producción | `docs/benchmarks.md`, `scripts/bench-ui.mjs` | Acotar la afirmación | **Corregido** en la documentación (sección de verificación independiente). El script no se amplió: **pendiente** |
| FP-02 | Medio | Arrastrar la línea de tiempo hacia atrás pierde fotogramas | 45 de 481 > 33 ms; máx. 68 ms | `ReplayHistory.seek`, `Controls.tsx` | Un salto por fotograma; puntos de control más densos | **Pendiente** (documentado) |
| FP-03 | Medio (solo desarrollo) | Trabajo O(N) por fotograma, duplicado | `computeMetrics` 6 veces por fotograma | `MetricsPanel`, `Reading`, `Chart`, `Stage` | Calcular una vez por cursor | **Pendiente** (documentado). En producción cabe en el fotograma hasta 3 000 eventos |
| FP-04 | Bajo | Maquetación forzada en cada operación en la pestaña Código | Máx. 19,2 ms | `CodePanel.tsx` | Desplazar solo al cambiar la línea activa | **Corregido sin prueba**: el efecto depende de la línea activa; sin animación suave a 2x o más |
| FP-05 | Bajo | `Controls` sin selector | ≈ 2 % del tiempo ocupado | `Controls.tsx`, `Header.tsx` | Selectores | **Pendiente** |
| FP-06 | Bajo | Recalcular es una tarea síncrona de 51–105 ms | 30 muestras | `player.ts` | Documentar | **Documentado** |
| FP-07 | Bajo (sospecha) | `Math.max(...)` sobre series completas | No falló con 10 000 eventos | `Chart.tsx` | Bucle | **Pendiente**; el tope de 3 000 lo mantiene lejos del límite |

Verificado sin hallazgos: causa raíz coherente, sin fugas en 30 recálculos, clic en pausa en un fotograma, límites
declarados correctos.

## UI/UX y accesibilidad

| Id | Sev. | Descripción | Evidencia | Componente | Recomendación | Estado |
|---|---|---|---|---|---|---|
| UX-01 | Crítico | Diagrama ilegible a 1280×720 y 1366×768 con métricas | Etiquetas de 3,2–3,8 px | `Stage.tsx`, `app.css` | ≥ 9 px efectivos; rediseñar la vista | **Pendiente**. Exige rediseñar el diagrama; declarado en la guía docente y en limitaciones. Resolución recomendada: 1920×1080 o superior |
| UX-02 | Alto | Zoom al 200 % rompe la interfaz | Escenario de 12 px de alto | `.app` | Desplazamiento y altura mínima | **Mitigado**: desplazamiento del documento y escenario de 320 px por debajo de 540 px de alto o 760 px de ancho. No verificado con zoom real |
| UX-03 | Alto | Espacio no activaba los botones enfocados | Iniciaba la reproducción | `App.tsx`, `Stage.tsx` | No interceptar sobre botones | **Corregido**. Prueba e2e de teclado |
| UX-04 | Alto | Tarjeta de pregunta declarada modal sin serlo | `aria-modal` sin trampa de foco | `QuestionCard.tsx` | Quitar `aria-modal`; foco a la respuesta | **Corregido sin prueba específica** |
| UX-05 | Alto | Selector de capítulo inutilizable con flechas | `blur()` en cada cambio | `App.tsx` | Eliminar el blur | **Corregido**: el foco solo se libera tras elegir con ratón. Prueba e2e |
| UX-06 | Medio | El control de tipografía no afecta al diagrama | 3,3 px a 140 % | `Stage.tsx` | Escalar el SVG | **Pendiente** (ligado a UX-01) |
| UX-07 | Medio | En 4K el diagrama escala y el resto no | Tablas de ≈ 10 px | `app.css` | Base tipográfica fluida | **Pendiente** |
| UX-08 | Medio | Grupo de modos sin patrón de radios | Flechas sin efecto | `Controls.tsx` | Foco itinerante | **Corregido**: las flechas mueven el foco; Espacio o Enter eligen. Prueba e2e |
| UX-09 | Medio | Contraste no textual insuficiente | Bordes 1,55:1; conectores 2,18:1 | `app.css` | ≥ 3:1 | **Mitigado**: bordes de nodos, conectores, botones y divisores aclarados; eventos futuros con opacidad 0,6. No se volvió a medir cada caso |
| UX-10 | Medio | Botones solo con icono por debajo de 1500 px | Solo `title` | `Controls.tsx` | Descripción visible con foco | **Pendiente** |
| UX-11 | Medio | Paquetes de evento inalcanzables por teclado | `tabindex="-1"` | `Stage.tsx` | Foco itinerante por carril | **Pendiente**. Alternativas: historial y resumen textual |
| UX-12 | Bajo | Estructura semántica pobre | Sin `h1`; reloj sin rol | Varios | `h1`, roles, enlace de salto | **Mitigado**: `h1` oculto y rol en el reloj. `aria-labelledby` de paneles y enlace de salto: pendientes |
| UX-13 | Bajo | Texto que cruza su caja; truncados sin alternativa | 6–38 px de desborde | `Stage.tsx` | Abreviar | **Pendiente** |
| UX-14 | Bajo | Objetivos táctiles pequeños | Divisores de 5 px | `app.css` | ≥ 24 px | **Pendiente** |

Verificado sin hallazgos: sin solapes de etiquetas en 5 resoluciones × 6 estados, contraste de texto del SVG ≥ 5,4:1,
diálogos con foco inicial, trampa, Esc y retorno, pestañas y divisores con teclado, movimiento reducido.

## Pedagogía

| Id | Sev. | Descripción | Evidencia | Componente | Recomendación | Estado |
|---|---|---|---|---|---|---|
| PED-01 | Crítico | En evaluación, 8 de 15 preguntas no podían mostrarse | Solo las que tienen instante | `TeacherDrawer`, `Controls` | Botón de preguntas del capítulo | **Corregido**: menú «Preguntas (n)». Prueba e2e |
| PED-02 | Crítico | Sin código, la evaluación se abandonaba con un clic | `Controls.tsx` | Evaluación | Código obligatorio o confirmación | **Corregido**: salir siempre pide confirmación (o código). Prueba e2e |
| PED-03 | Alto | Fugas con el candado: casos, notas del glosario, nombres de variantes, objetivo | Varias vistas | Evaluación | Bloquear u ocultar | **Corregido**. Prueba e2e. El historial y las anotaciones del código siguen visibles y así se declara |
| PED-04 | Alto | No hay evidencia de aprendizaje | No se captura respuesta | `QuestionCard` | Campo de predicción o indicarlo | **Documentado** en la guía (respuestas fuera de la aplicación) |
| PED-05 | Alto | «¿Qué ocurrirá a continuación?» anulaba las preguntas de predicción | Nivel 1 | `ExplainPanel` | Ocultarlo con pregunta pendiente | **Corregido sin prueba específica** (modo guiado) |
| PED-06 | Alto | Los niveles filtran filas, no adaptan el lenguaje | Offsets en nivel 1 | `explain.ts` | Redacción por nivel | **Pendiente** (documentado) |
| PED-07 | Alto | La guía docente contradecía la neutralidad | «Cambia latencia por complejidad» | `docs/guia-docente.md` | Reescribir | **Corregido** (guía reescrita) |
| PED-08 | Medio | Guía desactualizada | Sin modos ni evaluación | Guía | Completar | **Corregido**: modos, niveles, modalidades, lectura del resultado, evaluación, dos sesiones |
| PED-09 | Medio | Objetivos no observables | «Entender», «Observar», «Experimentar» | `chapters.ts` | Reformular | **Corregido** en los capítulos 1, 8 y 13. Pregunta sobre ventanas de sesión en el capítulo 9: **pendiente** |
| PED-10 | Medio | El capítulo 11 cambia dos variables sin declararlo | Garantía e instante del fallo | `chapters.ts` | Declararlo | **Corregido**: texto de cada variante |
| PED-11 | Medio | Posible discrepancia entre respuesta y lectura | Media frente a máxima | `outcome.ts`, `chapters.ts` | Informar ambas | **Corregido** (ver DE-01) |
| PED-12 | Medio | Errores conceptuales ausentes | «Streaming = tiempo real», etc. | Glosario, capítulos | Añadirlos | **Mitigado**: añadidos al glosario y a la guía; no a las preguntas q1 y q12 |
| PED-13 | Bajo | La convención terminológica no se cumple en todos los textos | «scheduler», «broker», «buffer» | Varios | Uniformar | **Pendiente** |

## Arquitectura

| Id | Sev. | Descripción | Componente | Estado |
|---|---|---|---|---|
| ARQ-01 | Alto | `docs/arquitectura.md` describía la estructura anterior | Documentación | **Corregido** |
| ARQ-02 | Alto | La hoja de estilos del módulo es global y la carga el shell | `styles/app.css` | **Documentado** como deuda previa al segundo módulo |
| ARQ-03 | Medio | Clave de almacenamiento sin identificador de módulo | `player.ts` | **Documentado** (convención para módulos nuevos) |
| ARQ-04 | Medio | `Prio` del dominio en el núcleo compartido | `shared/simulation/kernel.ts` | **Documentado** |
| ARQ-05 | Medio | Glosario compartido con conocimiento de módulos | `shared/glossary` | **Documentado** (aceptada) |
| ARQ-06 | Medio | Desmontar no pausaba; comentario incorrecto en el shell | `App.tsx`, `Shell.tsx` | **Corregido**. Prueba e2e |
| ARQ-07 | Medio | Reglas CSS que se sobrescriben por orden | `app.css` | **Documentado**; esta fase añadió más reglas al final |
| ARQ-08 | Bajo | `cop` y trampa de foco duplicados | Módulo, `shared/ui` | **Documentado** |
| ARQ-09 | Bajo | Aserciones `as` evitables; `noUncheckedIndexedAccess` desactivado | Varios | **Documentado** |
| ARQ-10 | Bajo | `player.ts` con varias responsabilidades | `player.ts` | **Documentado** |
| ARQ-11 | Bajo | `ReplayHistory`: contratos implícitos | `shared/simulation/history.ts` | **Documentado** en arquitectura |

Verificado sin hallazgos: dirección de dependencias, contrato mínimo y suficiente, carga diferida real, efectos
limpiados al desmontar, TypeScript estricto sin `any` en `src/`.

## Seguridad

| Id | Sev. | Descripción | Componente | Estado |
|---|---|---|---|---|
| SEG-01 | Medio | El candado no cubría el capítulo de casos | `player.ts`, `CasesView` | **Corregido** (interfaz y almacén). Prueba e2e |
| SEG-02 | Medio | Recargar salía de la evaluación sin código | `player.ts` | **Corregido**: marca en `sessionStorage` con la huella del código (ver QA-01). Prueba e2e |
| SEG-03 | Bajo | Código con espacios dejaba bloqueado al docente | `setMode`, `unlockAnswers` | **Corregido**. Prueba e2e |
| SEG-04 | Bajo | Tamaños de panel sin límites al cargar | `loadSettings` | **Corregido sin prueba específica**: fuera de rango se descartan |
| SEG-05 | Inf. | El modo evaluación es control de aula, no seguridad | Documentación | **Documentado** en guía y limitaciones; texto del diálogo ajustado |
| SEG-06 | Inf. | CSP correcta; endurecimiento opcional | `vite.config.ts` | **Documentado** (`frame-ancestors` por cabecera si se publica) |
| SEG-07 | Inf. | Dependencias con rangos `^` | `package.json` | **Documentado**: instalar con `npm ci` |

Verificado sin hallazgos: CSP efectiva, sin red, sin inyección, `localStorage` corrupto no rompe, `window.__dvl`
ausente en producción, sin secretos versionados. `npm audit` (ejecutado por el implementador): 0 vulnerabilidades.

## QA adversarial

El revisor atacó el motor (600 configuraciones aleatorias con incidentes), el reproductor (3 000 saltos aleatorios por
capítulo), la interfaz y el modo evaluación. El código cambió mientras probaba; reverificó sus hallazgos contra la
versión vigente.

| Id | Sev. | Descripción | Evidencia | Componente | Recomendación | Estado |
|---|---|---|---|---|---|---|
| QA-01 | Alto | Recargar anulaba el código del docente en evaluación | Tras F5, «Autorizar respuestas» no pedía código | `stores/player.ts` | Guardar una huella del código | **Corregido**: huella (no criptográfica) en `sessionStorage`. Prueba e2e |
| QA-02 | Medio | Las tasas «últimos 2 s» de la tabla se calculaban respecto de la última operación, no del reloj | Capítulo 5 al final: 0,5 ev/s con la gráfica en 0 | `metrics.ts`, `player.ts` | Usar el reloj simulado | **Corregido**: las métricas y la lectura reciben el reloj simulado. Prueba e2e |
| QA-03 | Medio | Cambiar «Intervalo Batch» con eventos explícitos no ajustaba la duración | Intervalo 7 s: Batch publica 5 de 6 | `params.ts` | Extender la duración | **Corregido sin prueba específica**: la duración alcanza el disparo posterior a la última llegada |
| QA-04 | Medio | El deslizador «Capacidad por consumidor» no conserva el valor elegido | 120 → 125 ev/s; 142 de 200 valores no hacen ida y vuelta | `params.ts` | Guardar la capacidad pedida | **Pendiente** |
| QA-05 | Bajo-Medio | «Evento duplicado» antes de la primera llegada invertía original y copia | El original se rechazaba como duplicado | `engine/events/generator.ts` | No inyectar sin evento previo | **Corregido**. Prueba QA-05 |
| QA-06 | Bajo-Medio | La gráfica desaparece en ventanas pequeñas | 800×600: SVG de 0 px de alto; 320×480: desborde | `app.css` | Apilar o avisar | **Pendiente**. Por debajo de 1280×720 la interfaz no está soportada |
| QA-07 | Bajo | La tecla G desactivaba el modo guiado en evaluación | `guided = false` | `App.tsx` | Comprobar el modo | **Corregido**. Prueba e2e |
| QA-08 | Bajo | Los atajos no ignoraban la autorrepetición | 32 alternancias al mantener Espacio | `App.tsx` | `e.repeat` | **Corregido sin prueba específica** (las flechas sí se repiten) |
| QA-09 | Bajo | Tabla y gráfica difieren a mitad de un instante | Una muestra por instante | `engine/simulate.ts` | — | **Pendiente** (documentado: la serie guarda el valor final de cada instante) |
| QA-10 | Bajo | La «velocidad efectiva» queda obsoleta tras pausar y saltar | Muestra la de la reproducción anterior | `Controls.tsx` | Reiniciarla | **Pendiente** |
| QA-11 | Bajo (solo API) | Sin validación de configuración: cuelgues y excepciones | `batch.interval = 0`, `consumers = 0`, `slide = 0`, `factor = NaN` | `engine/simulate.ts` | Validar | **Corregido**: `assertConfig` rechaza con mensaje claro. Prueba QA-11. `step(0.5)`, `inject('x')` y `setVariant('x')` por API: sin cambios |

Ataques resistidos (según el revisor): pruebas aleatorias del motor sin excepciones, `NaN`, tiempos decrecientes ni
fallos de conservación; `History.seek` igual a la reproducción directa; 3 000 saltos aleatorios sin discrepancias;
inyectar no altera el pasado; `setParam` con valores inválidos; `localStorage` corrupto; rutas anómalas; 12 idas y
vueltas biblioteca ↔ simulación sin oyentes duplicados; evaluación sin recarga; 0 errores de consola.
