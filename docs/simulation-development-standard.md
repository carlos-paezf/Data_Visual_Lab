# Estándar de desarrollo de nuevos simuladores

Este documento fija lo que debe cumplir un simulador para incorporarse a Data Visual Lab. Se redactó a partir del
primer módulo (`src/simulations/batch-vs-streaming`), que sirve de referencia, no de molde: un módulo nuevo puede usar
otro modelo de ejecución si lo justifica (§7).

Cada simulador empieza con una especificación escrita con la plantilla
[`plantilla-especificacion-simulador.md`](plantilla-especificacion-simulador.md). El código no se inicia hasta que la
especificación responde a los veinte puntos.

Palabras de obligación: **debe** = requisito de aceptación; **conviene** = recomendación que se puede omitir
justificándolo en la especificación.

## Restricciones de plataforma (válidas para todos los módulos)

- Sin backend, sin red, sin servicios de IA en ejecución, sin cuentas ni suscripciones.
- Sin dependencias nuevas salvo autorización expresa y justificación en la especificación.
- El módulo vive en `src/simulations/<id>/` y solo exporta un `SimulationModule` (`src/platform/contracts.ts`).
  Depende de `src/shared` y de los tipos de `src/platform/contracts.ts`; nunca de otro módulo ni del resto del shell.
- La experiencia común **debe** componerse con el núcleo compartido (`SimulationShell`, `ShellHeader`,
  `ShellControls`, controles, evaluación, inspectores, visor de código): no se copia de otro simulador. Contratos y
  guía en [nucleo-compartido.md](nucleo-compartido.md).
- Se registra en `src/platform/catalog.ts`. Mientras no cumpla los criterios de aceptación (§20) permanece como
  `planned` y la biblioteca no lo enlaza.

## 1. Definición del objetivo pedagógico

- El simulador **debe** declarar entre uno y tres objetivos generales y un objetivo por capítulo.
- Cada objetivo **debe** ser observable: verbo de acción («comparar», «predecir», «explicar por qué») y evidencia
  comprobable en la simulación. «Entender X» no es un objetivo aceptable.
- **Debe** indicar qué decisión profesional ayuda a tomar y su relación con adquisición, gestión o gobernanza de datos.

## 2. Prerrequisitos conceptuales

- **Debe** listar qué se supone conocido y qué términos introduce.
- Todo término nuevo **debe** registrarse en el glosario central (`src/shared/glossary/glossary.ts`) con su nombre en
  español, su término técnico en inglés y la lista de módulos que lo usan. La primera aparición en pantalla usa la
  forma «Término en español (English Term)».
- Si depende de otro simulador, **debe** decirlo; la biblioteca no impone un orden.

## 3. Guion narrativo

- **Debe** existir un guion por capítulos antes de programar: pregunta inicial, qué se muestra, qué debe notar el
  estudiante, idea que queda.
- Cada capítulo introduce **como máximo dos conceptos nuevos**. Si necesita más, se divide o se reparte por niveles de
  profundidad (§13).
- El guion **debe** poder recorrerse en una clase (referencia: 12–20 minutos por capítulo en modo presentación).

## 4. Diseño de escenarios

- Los escenarios son datos declarativos y deterministas (semilla fija). La misma configuración **debe** producir el
  mismo resultado.
- **Neutralidad**: cuando se comparan alternativas, todas reciben la misma entrada. Toda diferencia de parámetros
  entre alternativas (costos, capacidades) **debe** mostrarse al usuario.
- **Debe** haber al menos un escenario en el que cada alternativa comparada resulte preferible según algún criterio, y
  uno en el que todas fallen. No se admite un escenario construido para que una alternativa gane sin declararlo.
- Las conclusiones mostradas **deben** derivarse de las métricas del escenario en curso, no de texto fijo.

## 5. Modelo de dominio

- **Debe** definir entidades, estados y transiciones válidas en TypeScript estricto, separados de la interfaz.
- Los estados terminales **deben** ser explícitos (por ejemplo: publicado, rechazado, fallido): ningún elemento
  desaparece sin destino contabilizado.
- **Debe** declarar qué simplifica respecto de los sistemas reales y decirlo también en la interfaz o en la guía
  docente. No se afirma reproducir el protocolo de ningún producto.

## 6. Contratos de datos

- Configuración, eventos de entrada, operaciones y resultado **deben** tener tipos exportados; sin `any`.
- La configuración que entra desde la interfaz o desde `localStorage` **debe** validarse y acotarse (rangos, tipos,
  valores no finitos) antes de llegar al motor.
- El contrato con la plataforma es `SimulationModule { meta, load }`; el componente recibe `SimulationProps`.
  El módulo no escribe en claves de almacenamiento ni en variables globales que no lleven su identificador.

## 7. Modelo de ejecución

- **Debe** elegir y justificar su modelo: eventos discretos (`src/shared/simulation/kernel.ts`), pasos discretos,
  máquina de estados, cálculo directo u otro. La plataforma no obliga a usar eventos discretos.
- El cálculo **debe** estar separado de la reproducción: primero se obtiene una traza o secuencia de estados; la
  interfaz solo la recorre. Si el modelo es una secuencia de operaciones, puede reutilizar
  `ReplayHistory<S, O>` (`src/shared/simulation/history.ts`).
- Retroceder, avanzar y saltar **deben** dar el mismo estado que reproducir desde el inicio.
- Si el dominio tiene tiempo simulado, es entero (ms) y nunca depende del reloj real. Un dominio sin reloj no lo
  inventa: su posición lógica es un paso, una fila o un estado.
- La reproducción **debe** entregarse al armazón como `PlaybackController` (`src/shared/playback/contracts.ts`), con
  `createStepPlayback` o un adaptador propio, declarando solo las capacidades que soporta. La especificación indica
  la unidad de la posición lógica y distingue posición lógica, progreso visual, tiempo de reproducción y tiempo
  simulado.

## 8. Invariantes

- **Debe** listar sus invariantes y cada uno **debe** tener una prueba automática. Mínimos:
  - conservación: lo generado es igual a la suma de sus destinos en todo instante;
  - monotonía del tiempo en la traza;
  - determinismo;
  - equivalencia entre salto y reproducción;
  - ausencia de `NaN`/`Infinity` en métricas y series.
- Conviene comprobarlos también con configuraciones límite (cero elementos, valores mínimos y máximos, incidentes
  simultáneos).

## 9. Diseño visual

- **Debe** verse completo y legible en 1280×720, 1366×768, 1920×1080, 2560×1440 y 3840×2160, sin desplazamiento
  horizontal y sin solapes.
- Usa las variables de `src/styles/tokens.css` (tema oscuro), los componentes de `src/shared/ui` (pestañas, divisores,
  diálogo de glosario, `FitSvg`) y el armazón de `src/shared/ui/sim-shell.css`. No introduce una identidad visual propia.
- Sus estilos propios van en una hoja del módulo, con todas las reglas bajo una clase raíz (`.<id-corto> { … }`) y
  `@keyframes` con ese prefijo. No escribe en las hojas compartidas reglas que solo él necesita.
- En la maquetación compacta (menos de 1900 × 1000) los rótulos principales del diagrama miden al menos 14 px y el
  texto secundario 12 px **efectivos** (tamaño × escala del SVG); se reduce información antes que tamaño. Se verifica
  con una prueba como `e2e/legibility.spec.ts`.
- El diagrama principal ocupa la mayor superficie; los paneles secundarios son plegables.
- Las etiquetas del diagrama **deben** conservar un tamaño efectivo legible en la resolución menor; si no caben, se
  resumen, no se encogen.

## 10. Semántica de colores

- Un color significa lo mismo en todo el simulador y **debe** documentarse en una leyenda visible.
- El estado nunca se comunica solo con color: se acompaña de forma, icono, patrón o texto.
- Contraste mínimo: 4,5:1 para texto y 3:1 para elementos gráficos y foco.
- Los colores ya asignados por la plataforma (por ejemplo, error, advertencia, éxito) no se reutilizan con otro sentido.

## 11. Animaciones

- Toda animación **debe** explicar un cambio de estado (origen, destino, causa). No se admiten animaciones decorativas.
- **Debe** respetar `prefers-reduced-motion`: sin movimiento, el estado final debe seguir siendo comprensible.
  El núcleo ofrece la preferencia `MotionPref` (`src/shared/ui/motion.ts`):
  - `auto` (por defecto) sigue al sistema;
  - `reduced` y `full` son decisiones explícitas del docente, en ambos sentidos.

  El módulo guarda `motion` y calcula el valor efectivo con `useReducedMotion(motion)`. Pasa al shell
  `display={{ fontScale, reducedMotion, motion }}`. Cambiar el movimiento nunca altera el estado lógico
  (`tests/motion.test.ts`, `e2e/motion.spec.ts`).
- Por encima de un umbral de elementos (en el módulo de referencia, 150) se pasa a una representación agregada.
- La duración se subordina al control temporal de la plataforma (modalidad temporal y modalidad pedagógica); no se
  presenta como exacta una velocidad que incluye pausas.

## 12. Sincronización con código

- Si el simulador muestra código o seudocódigo, cada operación **debe** resaltar la línea que la produce.
- El código mostrado es ilustrativo y **debe** indicarlo; no se presenta como implementación de un producto real.
- El resaltado sigue al cursor en avance, retroceso y salto.

## 13. Explicaciones contextuales

- Cada operación explica, como mínimo: qué ocurrió, por qué, qué cambió (antes/después) y qué ocurrirá a continuación.
- Las decisiones **deben** mostrar la condición evaluada y su resultado; las esperas, la condición pendiente; los
  fallos, su consecuencia.
- Las explicaciones se organizan en niveles de profundidad. El contenido avanzado no se elimina: se muestra en niveles
  superiores.
- Los textos se generan desde el estado del motor, no se escriben a mano por escenario.

## 14. Métricas

- Cada métrica **debe** tener definición, unidad y fórmula documentadas, y una prueba que la compare con un cálculo
  independiente.
- Si un nombre de métrica tiene varias acepciones en la literatura, se elige una y se declara.
- Tabla, diagrama, gráficas y lectura del resultado **deben** coincidir en todo instante (misma fuente de datos).
- No se muestran métricas cuyo cálculo no se haya verificado.

## 15. Incidentes

- Los incidentes (fallos, picos, datos defectuosos) son entradas declarativas con instante y parámetros, visibles para
  el usuario y eliminables.
- **Debe** documentarse el efecto esperado de cada uno y probarse que los invariantes (§8) se mantienen con ellos,
  también combinados.
- Un incidente no puede hacer desaparecer elementos sin contabilizarlos.

## 16. Preguntas formativas

- Cada capítulo incluye al menos una pregunta que exija predecir u observar la simulación; no preguntas de memoria.
- Cada pregunta **debe** tener respuesta, justificación verificable en la simulación y errores conceptuales frecuentes.
- En modo evaluación las respuestas permanecen ocultas hasta que el docente las autoriza. El simulador **debe**
  revisar que ninguna otra vista (explicaciones, historial, notas, lectura del resultado) las revele.
- El candado es un control de aula, no una medida de seguridad, y así debe documentarse.
- **Política de evidencia frente a respuesta**: la evidencia necesaria para resolver una pregunta **debe** permanecer
  visible bajo candado; las conclusiones que el estudiante debe construir **deben** permanecer ocultas. No se oculta de
  forma global ni indiscriminada.
- Cada pregunta **conviene** que declare un contrato ligero: `evidence` (claves de elementos que deben verse para
  responderla) y `reveals` (claves de elementos que delatan la respuesta). Con candado se ocultan los `reveals` del
  capítulo salvo los que otra pregunta declare como `evidence`. Si una clave figura en los dos, gana la evidencia y el
  conflicto se documenta. Implementación de referencia: `concealedKeys` en
  `src/simulations/data-quality/content/questions.ts`.
- Casos de referencia:
  - Data Quality, cap. 12: la tabla del síntoma queda visible como evidencia.
  - Data Quality, cap. 14: un rótulo que nombra la respuesta («Variante experimental») pasa a un rótulo neutro
    («Cuarta tubería»).
  - Data Quality, cap. 13: los responsables quedan visibles porque son contexto; el aprobador se oculta porque una
    pregunta lo evalúa.

## 17. Accesibilidad

- Todo se puede operar con teclado; el foco es visible y sigue un orden lógico. Los diálogos atrapan y devuelven el foco.
- Roles y nombres accesibles correctos; las pestañas y grupos de opciones siguen los patrones WAI-ARIA.
- El diagrama **debe** tener una alternativa textual equivalente, actualizada al pausar (no en cada fotograma).
- **Debe** funcionar con la fuente entre 85 % y 140 % y con movimiento reducido.
- **Debe** añadir sus pruebas automatizadas de accesibilidad y documentar las comprobaciones manuales no realizadas
  (por ejemplo, lectores de pantalla reales).

## 18. Rendimiento

- **Debe** declarar su volumen máximo y respaldarlo con mediciones guardadas en `bench-results/` y resumidas en
  `docs/benchmarks.md`. No se ofrece en la interfaz un volumen no medido satisfactoriamente.
- Referencia del módulo actual: cálculo de la traza sin bloquear la interacción y reproducción fluida en el volumen
  máximo ofrecido.
- Sin trabajo proporcional al volumen total en cada fotograma si puede evitarse; los estados grandes se leen del
  almacén, no se pasan como propiedades.
- La carga del módulo es diferida (`load: () => import(...)`); no aumenta el peso inicial de la biblioteca.

## 19. Pruebas

Un simulador **debe** entregar:

| Tipo | Contenido mínimo |
|---|---|
| Tipos | `tsc --noEmit` sin errores |
| Unitarias | Invariantes (§8), métricas (§14), incidentes (§15), validación de parámetros |
| Integración | Escenarios completos con resultados esperados; neutralidad de la comparación |
| Regresión | Una prueba por cada defecto corregido |
| Contrato | La reproducción cumple `PlaybackController` (instantánea estable, rango, capacidades); el módulo no importa de otro simulador |
| End-to-end | Recorrido de capítulos, controles, modos, evaluación |
| Resoluciones | Las cinco resoluciones de §9, con capturas revisadas visualmente |
| Accesibilidad | Teclado, roles, contraste, movimiento reducido |
| Rendimiento | Benchmarks de motor e interfaz en los volúmenes ofrecidos |

Los navegadores en los que no se haya ejecutado se declaran como no verificados. Una prueba no ejecutada no se
declara aprobada.

## 20. Criterios de aceptación

Un simulador pasa de `planned` a `available` cuando:

1. La especificación está completa y coincide con lo implementado.
2. Los puntos 1 a 19 se cumplen o su excepción está justificada por escrito.
3. Todas las pruebas de §19 se ejecutaron y pasan; las no ejecutables están documentadas.
4. Fue revisado por alguien distinto de quien lo implementó, al menos en rigor conceptual, pedagogía y accesibilidad;
   los hallazgos quedan en el registro con su estado.
5. La guía docente, el glosario y las limitaciones conocidas están actualizados.
6. No introduce red, backend, IA en ejecución ni dependencias no autorizadas, y la compilación de producción cumple
   la CSP.

Aprobar las pruebas no demuestra la corrección conceptual: la revisión independiente y las limitaciones documentadas
forman parte de la aceptación.

## Aplicación del estándar: Medallion (Fase 6)

El quinto simulador, [Arquitectura Medallion](medallion/README.md), es el ejemplo más reciente de cómo se cumplen los veinte puntos con un modelo de ejecución distinto de los anteriores. Su
[especificación](medallion/especificacion.md) responde a los veinte puntos; este apartado resume lo que aporta como referencia.

| Punto | Cómo lo resuelve Medallion |
|---|---|
| §5 y §6 Modelo de dominio y contratos | Dominio puro en `domain/`; cuatro contratos de datos entre capas (versionados 1.0 y 2.0) validados **como dato**, sin ejecutar código del usuario ([contratos](medallion/contratos.md)) |
| §7 Modelo de ejecución | Sin reloj de eventos discretos ni `Kernel`: `runPipeline(state, request)` es una función pura y la reproducción es por posición lógica sobre las operaciones (`stateAt(run, position)`) |
| §8 Invariantes | Conservación de registros, publicación atómica, inmutabilidad de versiones y APPEND equivalente a ejecución desde cero salvo una excepción declarada ([dominio](medallion/dominio.md)) |
| §14 Métricas | Una métrica no disponible es `null` con motivo, nunca 0 ([observabilidad](medallion/observabilidad.md)) |
| §15 Incidentes | Catálogo declarativo I01–I18 con causa, política y recuperación, cuya consecuencia sale del motor ([incidentes](medallion/incidentes.md)) |
| §16 Preguntas | 63 preguntas con `evidence` y `reveals` y 85 claves de elementos para el candado de Evaluación; el candado es pedagógico, no de seguridad ([guía docente](medallion/guia-docente.md)) |
| §19 Pruebas | Oráculo independiente (`reference.ts`, `labReference.ts`) contrastado con el motor, pruebas adversariales de datos hostiles, pruebas de contenido que fijan las cifras de la prosa frente al motor y E2E con axe ([pruebas](medallion/pruebas.md)) |
| §18 Rendimiento | Benchmark de `labExecute` y de la interfaz ([benchmarks](medallion/benchmarks.md)) |
| §20 Aceptación | Revisiones independientes R1 a R4 y registro de hallazgos ([hallazgos](medallion/hallazgos.md)); regresión final en [regresion](medallion/regresion.md) |

Lecciones que el estándar recoge de esta fase: (1) un laboratorio que genera datos debe comparar el motor con una referencia independiente y distinguir lo **solicitado**, lo **aceptado** y lo **efectivo**; (2) el
generador con semilla es compartido (`shared/random`) y no se copia en cada módulo; (3) el objetivo de la cabecera ocupa como máximo dos líneas y el texto completo queda en su atributo `title`; (4) una limitación
declarada (qué no modela el simulador) forma parte del contenido de cada capítulo y la fija una prueba.
