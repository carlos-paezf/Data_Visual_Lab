# Registro de hallazgos de la Fase 2.2: extracción del núcleo compartido

Fecha: 6 de diciembre de 2026. Commit de partida: `114cff8`. Objetivo de la fase: resolver ARQ2-01 (no existía un
armazón de simulador reutilizable) sin reescribir la aplicación y sin iniciar ETL vs. ELT.

Tres revisores independientes (subagentes sin acceso de escritura al proyecto) revisaron la extracción en paralelo:
arquitectura de software, frontend y rendimiento, y QA adversarial. Ninguno encontró hallazgos críticos ni altos.

Criterio aplicado: crítico, se corrige; alto, se corrige si compromete integridad, estabilidad, accesibilidad esencial
o extensibilidad; medio, solo si afecta al siguiente simulador o es una regresión relevante; bajo, se documenta y se
difiere salvo que la corrección sea trivial y segura.

## Resumen

| Severidad | Identificados | Corregidos | Diferidos o aceptados |
|---|---:|---:|---:|
| Crítico | 0 | 0 | 0 |
| Alto | 0 | 0 | 0 |
| Medio | 4 | 4 | 0 |
| Bajo | 12 | 6, más 1 parcial (ARQ3-02) | 5 |
| Informativo | 2 | — | 2 |

## ARQ2-01 (Fase 2.1) — Resuelto

| Campo | Contenido |
|---|---|
| Descripción | Cabecera, controles, línea de tiempo, modos, evaluación, bucle de reproducción y atajos vivían en Batch vs. Stream, atados a su almacén |
| Corrección | Núcleo en `src/shared`: `playback/`, `modes/`, `simulation-shell/`, `controls/`, `evaluation/`, `inspectors/`, `code-viewer/`. Batch vs. Stream lo compone mediante un adaptador de reproducción (`adapters/playback.ts`) |
| Evidencia | Fixture de otro dominio (`tests/fixtures/tabular/`, por pasos, sin reloj ni eventos discretos) montado sobre el armazón sin importar nada del módulo ni de `shared/simulation`; `tests/shared-core.test.ts`, `tests/shell-contracts.test.ts`, `e2e/shell.spec.ts` |
| Estado | **Resuelto**. Revisado por el revisor de arquitectura: «el núcleo compartido es independiente del motor» |

## Revisión de arquitectura

Veredicto del revisor: la fase puede cerrarse; el núcleo es independiente del motor de Batch vs. Stream.

| Id | Sev. | Descripción | Evidencia y comprobación | Componente | Impacto | Recomendación | Estado |
|---|---|---|---|---|---|---|---|
| ARQ3-01 | Medio | La guarda de dependencias permitía a un simulador nuevo importar de Batch vs. Stream y rechazaba sus propios archivos; ignoraba `import type` | Lectura de la expresión regular de `tests/shared-core.test.ts` | Prueba «grafo de dependencias» | La regla «no importar de otro simulador» quedaba sin vigilancia para ETL vs. ELT | Comparar el simulador de origen y el de destino | **Corregido** (`5b45f26`): cada simulador solo importa de `shared`, de `platform/contracts` y de sí mismo; prueba aparte para importaciones de solo tipos |
| ARQ3-02 | Bajo | Textos de Batch vs. Stream fijos en `shared`: «FIN DEL CAPÍTULO», «inyectar incidentes» (modo Laboratorio), «Preguntas del capítulo», marca `kind: 'incident'`, colores `--stream` y `--batch` en `sim-shell.css` | `ShellHeader.tsx`, `modes.ts`, `EvaluationTools.tsx`, `Timeline.tsx`, `sim-shell.css` | Armazón | Un simulador sin capítulos hereda esos textos | Neutralizar los literales | **Parcial**: «FIN» es ahora el rótulo por defecto y Batch vs. Stream pasa el suyo (`a01ccc4`). El resto se **difiere**: cambiar esos textos altera la interfaz verificada de Batch vs. Stream; se ajustará cuando ETL vs. ELT defina los suyos |
| ARQ3-03 | Bajo | La política de paneles enfoca `.metrics` y `.drawer`, clases que pone el módulo; las ranuras de métricas, panel docente y divisores solo las ejercita Batch vs. Stream | `useOverlayPolicy.ts`, `useShortcuts.ts` | Armazón | Un módulo que use esas ranuras sin esas clases pierde el foco en compacto sin aviso | Documentar el requisito | **Corregido en documentación** ([nucleo-compartido.md](nucleo-compartido.md), «Estilos») y en el comentario del gancho |
| ARQ3-04 | Bajo | El contrato de reproducción es más ancho que su uso: nadie lee `elapsedMs`, `simulatedMs` ni `progress`; `setSteps` y `ShownQuestion` no tienen consumidor | Búsqueda de lectores en `src/` | `playback/contracts.ts` | Un adaptador nuevo rellena campos que nadie lee | Aceptarlo como deuda; no ampliar el contrato | **Diferido**: se anotó en el contrato que `elapsedMs` es informativo. Se revisará con el segundo consumidor real |
| ARQ3-05 | Bajo | `idle` significa «al inicio» en el controlador por pasos y «nada que reproducir» en el adaptador; la línea de progreso redondea la posición | `stepPlayback.ts`, `adapters/playback.ts`, `Timeline.tsx` | Contrato | Ninguno para dominios de pasos enteros | Fijar el significado en el contrato | **Corregido** (`a01ccc4`): comentario del contrato; las posiciones son enteras |
| ARQ3-06 | Bajo | Imprecisiones de `nucleo-compartido.md`: omitía `shared/glossary`, se contradecía sobre registrar términos en `shared` y describía mal el alcance de `shared-core.test.ts` | Lectura del documento | Documentación | Guía inexacta | Corregir | **Corregido** |

## Revisión de frontend y rendimiento

Veredicto del revisor: extracción correcta en ciclo de vida, suscripciones, estilos y rendimiento; sin hallazgos
críticos, altos ni medios.

**«Retroceder y pintar» con 3 000 eventos (≈34 ms → ≈48 ms).** Conclusión: **variación experimental por
cuantización a fotogramas; no es una regresión**. Condiciones: mismo equipo (Windows 11), Chromium sin interfaz de
Playwright, 1920×1080, compilación de producción con `VITE_DVL_BENCH=1` de HEAD y de `114cff8` (exportado con
`git archive`, sin tocar el árbol de trabajo), seis lanzamientos alternados por compilación.

| 3 000 eventos | «Retroceder y pintar» (ms), seis pasadas | Trabajo síncrono (ms) |
|---|---|---|
| Antes (`114cff8`) | 46,7 · 45,3 · 45,6 · 33,1 · 33,9 · 32,9 | 14,5–21,4 |
| Después (núcleo compartido) | 48,8 · 32,9 · 45,8 · 31,7 · 30,0 · 46,6 | 15,1–17,8 |

El trabajo síncrono (≈16–17 ms; mediana de 48 repeticiones: 17,2 ms antes y 16,8 ms después) cae justo sobre el
presupuesto de un fotograma, y la medida solo puede valer dos o tres fotogramas. Las dos versiones dan ≈33 ms en la
mitad de las pasadas y ≈46–49 ms en la otra mitad. Las mutaciones del DOM por salto (168) y los nodos (1 600) son
idénticos. Con 1 500 eventos las dos dan ≈33 ms en todas las pasadas.

Además verificó: un único bucle de reproducción (como mucho un `tick` por fotograma, ninguno en pausa ni tras volver a
la biblioteca, en cinco ciclos, Chromium y WebKit); suscripciones del fixture 3 → 0 → 3 al montar, desmontar y volver;
la caché de la instantánea del adaptador cubre todo lo que lee; `App` no se suscribe al reloj; estilos calculados y
cajas idénticos antes y después en 6 estados y 2 resoluciones; roles y atributos de accesibilidad equivalentes.

| Id | Sev. | Descripción | Evidencia | Impacto | Recomendación | Estado |
|---|---|---|---|---|---|---|
| FP3-01 | Bajo | La cabecera se redibuja con más claves (instantánea completa de reproducción) | `Header.tsx`, `adapters/playback.ts` | Un render más de la cabecera por fotograma solo durante las pausas pedagógicas; 60 fps en ambas versiones | Ninguna: sería optimización prematura | **Aceptado** |
| FP3-02 | Bajo | `createStepPlayback.tick` descarta el sobrante entre pasos y no publica `elapsedMs` entre pasos | `stepPlayback.ts` | Ninguno hoy: nadie consume ese valor | `sinceStep -= interval` o documentarlo | **Diferido** |
| FP3-03 | Bajo | `setSteps` emite y pausa aunque el número de pasos no cambie | `stepPlayback.ts` | Ninguno hoy: sin llamadas | Salir si no cambia | **Diferido** hasta que exista un consumidor |
| FP3-04 | Bajo | `ref.current` se asigna durante el render en los ganchos de atajos y paneles | `useShortcuts.ts`, `useOverlayPolicy.ts` | No observado (un solo `toggle` tras cinco montajes) | Opcional | **Aceptado** |
| FP3-05 | Informativo | `requestAnimationFrame` de foco sin cancelar (igual que el original; inocuo) | `useOverlayPolicy.ts` | Ninguno | — | Aceptado |
| FP3-06 | Informativo | La animación de la pregunta usa `shell-rise` (mismos fotogramas clave) y `.inspector` define `--lane` | `shell-panels.css` | Sin efecto visual | — | Aceptado |

## Revisión de QA adversarial

Veredicto del revisor: la extracción no introduce regresiones en Batch vs. Stream ni contaminación entre módulos.
Chromium y WebKit, 1920×1080 y 1280×720.

| Id | Sev. | Tipo | Descripción y reproducción | Componente | Impacto | Estado |
|---|---|---|---|---|---|---|
| QA3-01 | Medio | Producto (contrato compartido) | Fixture: evaluación sin código → pregunta → autorizar → revelar → exploración → evaluación con código. La respuesta, la justificación y los errores frecuentes seguían en pantalla con el candado puesto. Batch vs. Stream no lo sufría porque su almacén retira la pregunta | `shared/evaluation/QuestionCard.tsx`; fixture | Un módulo nuevo fugaba respuestas si no replicaba esa limpieza | **Corregido** (`a01ccc4`): el componente compartido solo muestra la respuesta si `revealed && !locked`; el fixture retira la pregunta al cambiar de modo. Regresión en `e2e/shell.spec.ts` |
| QA3-02 | Medio | Producto, previo a la extracción | A 1280×720, cargar el simulador (o reducir desde 1920 con el código abierto) y pulsar Espacio: el foco aparecía en «Código» y Espacio abría el panel en lugar de reproducir | `useOverlayPolicy` | Heredado por todos los módulos del armazón | **Corregido** (`a01ccc4`): los cierres que decide la propia política no devuelven el foco al conmutador. Regresión para el fixture y Batch vs. Stream |
| QA3-03 | Bajo | Pruebas (fixture) | En compacto, Esc no cerraba el panel de código del fixture | `TabularApp.tsx` | Solo el fixture | **Corregido** (`a01ccc4`). Esc sigue siendo decisión de cada módulo (`onEscape`) |
| QA3-04 | Bajo | Producto | El fixture mostraba «FIN DEL CAPÍTULO» sin tener capítulos | `ShellHeader` | Texto impropio en módulos sin capítulos | **Corregido** (`a01ccc4`); ver ARQ3-02 |
| QA3-05 | Bajo | Producto, solo por API | `playback.step(NaN)` mostraba «Paso NaN de 11»; `step(5)` saltaba cinco pasos | `stepPlayback.ts` | Solo llamando a la API con valores no previstos | **Corregido** (`a01ccc4`): un paso es exactamente ±1 |
| QA3-06 | Medio | Entorno, facilitado por las pruebas | Fallo intermitente `UNKNOWN: unknown error, open '…docs\capturas\…'` (una de 452, en pruebas distintas). No hay colisión de nombres ni reintentos. Reproducido el mecanismo: la escritura falla así cuando otro proceso tiene el archivo abierto (candidatos: indexador de Windows o un `git status`; no confirmado) | `e2e/legibility.spec.ts`, `e2e/layout.spec.ts` | Una ejecución completa podía fallar sin defecto de producto | **Corregido en las pruebas** (`a99cac7`): la captura se toma en memoria y se escribe con reintentos (`saveShot`). No cambia ninguna comprobación |

Resistió: 22 alternancias entre fixture, biblioteca y Batch vs. Stream con reproducción en marcha (suscripciones 3
montado, 0 fuera, sin crecer); abandono por enlace, fragmento y botón atrás; atajos que no actúan sobre el módulo no
montado; claves `dvl:<id>:eval` independientes, recarga en evaluación, códigos incorrectos o en blanco, doble envío;
ninguna fuga en texto, `title` ni `aria-*` con el candado (fixture: 12 posiciones; Batch vs. Stream: 13 capítulos,
salvo en WebKit a 1280×720, donde esa pasada del revisor no terminó); coherencia de tabla, código, explicación e
inspector del fixture en las 12 posiciones, adelante y atrás; capacidades; atajos, foco, selectores y 800×600 en
Batch vs. Stream sin errores de consola; el fixture se ve bien sin haber cargado Batch vs. Stream.

## Verificación independiente de las correcciones

Ningún hallazgo fue crítico ni alto, de modo que la comprobación independiente no era obligatoria. Aun así, las
correcciones que tocan código compartido se devolvieron al revisor de QA, que no las había implementado:

| Corrección | Resultado del revisor (Chromium y WebKit, 1920×1080 y 1280×720; 26 comprobaciones) |
|---|---|
| QA3-01 | **Verificado**: con la secuencia original no hay respuesta, justificación ni errores frecuentes en el DOM; forzar una pregunta revelada con el candado muestra «Respuesta bloqueada»; al autorizar con el código aparece. En Batch vs. Stream revelar sigue funcionando fuera de evaluación y con evaluación autorizada |
| QA3-02 | **Verificado**: en carga directa a 1280×720 y al reducir desde 1920 con el código abierto el foco no salta y Espacio reproduce. Lo legítimo se conserva: abrir «Código» enfoca el panel; cerrarlo con Esc o C devuelve el foco al conmutador; abrir Métricas con Código abierto cierra Código y enfoca Métricas. No encontró ninguna marca de cierre automático colgada |
| QA3-03, QA3-04, QA3-05 | **Verificados** |
| QA3-06 | **Adecuada por lectura** (no ejecutó la batería). Observación: las capturas versionadas se reescriben en cada ejecución y siguen apareciendo como modificadas en `git status` |
| ARQ3-01 | No se devolvió al revisor: es un cambio de una prueba, comprobado solo por quien lo implementó (16 de 16 en `tests/shared-core.test.ts`) |

Completó además la pasada que había quedado sin terminar: en WebKit a 1280×720 tampoco hay fugas con el candado en los
13 capítulos de Batch vs. Stream.

Tras las correcciones, la batería completa pasó íntegra en una sola ejecución (ver [pruebas.md](pruebas.md)).

## Hallazgos diferidos y justificación

| Id | Motivo |
|---|---|
| ARQ3-02 (resto) | Cambiar textos y colores compartidos altera la interfaz ya verificada de Batch vs. Stream; se hará con los requisitos reales de ETL vs. ELT |
| ARQ3-04 | Campos sin lector: no molestan y retirarlos ahora sería cambiar el contrato sin un segundo consumidor real |
| FP3-01, FP3-04 | Sin efecto medible; optimización prematura |
| FP3-02, FP3-03 | Sin consumidor; se corrigen cuando alguien use `elapsedMs` o `setSteps` |

Siguen vigentes los diferidos de la Fase 2.1 ([registro](registro-hallazgos-fase-2-1.md)): Firefox no ejecutable en
este equipo, verificaciones manuales de accesibilidad y límite oficial de 3 000 eventos.
