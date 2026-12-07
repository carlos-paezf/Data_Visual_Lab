# Arquitectura · Integración vs. Federación

Cuarto simulador de la plataforma. Sigue el estándar de `docs/simulation-development-standard.md` y usa el núcleo
compartido; no importa nada de los otros simuladores (comprobado: 0 importaciones de `batch-vs-streaming`,
`etl-vs-elt` ni `data-quality`).

## Capas

```
src/simulations/integration-vs-federation/
├── domain/      puro y determinista: sin React, sin zustand, sin núcleo compartido (0 importaciones)
├── state/       almacén (zustand), escenario, vista derivada y cálculos memorizados por capítulo
├── content/     capítulos, preguntas, conclusiones, explicaciones, guía docente, formato
├── components/  vistas React (escenario, paneles, exploradores)
├── styles/      ivf.css, con raíz `.ivf`
├── app/App.tsx  montaje en SimulationShell
└── index.ts     contrato del módulo para el catálogo de la plataforma
```

- **Dominio** (`domain/`): catálogo de fuentes simuladas, operadores con semántica SQL, planificador educativo,
  ejecutor de DAG, referencia independiente, vigencia, caché, seguridad, linaje, incidentes, costos, joins
  distribuidos, laboratorio de delegación y código ilustrativo. Detalle en [dominio.md](dominio.md) y los documentos
  temáticos.
- **Estado** (`state/`): `store.ts` sanea cada parche (lista blanca de claves, rangos, ids conocidos);
  `view.ts` deriva la vista como función pura de (traza, posición): saltar a la posición n equivale a reproducir n
  pasos. `explore.ts`, `operate.ts` y `govern.ts` calculan, con memoria, las cifras de los capítulos 2–8, 9–12 y 13–16.
- **Contenido** (`content/`): 16 capítulos (`chapters.ts`), 45 preguntas repartidas en `questions.ts`,
  `explorerQuestions.ts`, `operateQuestions.ts` y `governQuestions.ts`, con respuestas compuestas con cifras del
  dominio; `conclusions.ts` centraliza los textos que oculta el candado; `teacherGuide.ts`, la guía docente.

## Núcleo compartido

| Uso | Componente del núcleo | Cómo |
|---|---|---|
| Armazón, cabecera, controles | `SimulationShell`, `ShellHeader`, `ShellControls` | Reutilizado sin cambios |
| Reproducción paso a paso | `createStepPlayback`, `usePlayback` | Reutilizado |
| Modos y candado de evaluación | `createModeSession` (`modes`) | Reutilizado |
| Preguntas | `QuestionCard`, contratos de `evaluation` | Reutilizado; política evidencia/respuesta del estándar §16 |
| Código | `CodeListing` | Reutilizado (SQL, Python y EXPLAIN ilustrativos) |
| Historial | `OperationLog` | Reutilizado |
| Panel docente | `TeacherPanel` | Reutilizado |
| Atajos | `useShortcuts` | Reutilizado; corregido en el núcleo: Espacio sobre una casilla ya no reproduce |
| Movimiento, pestañas, medios | `motion`, `Tabs`, `hooks` | Reutilizado |
| Glosario | `src/shared/glossary` | Ampliado con 14 términos del módulo |

Cambios al núcleo durante la fase, todos retrocompatibles y cubiertos por las E2E de los cuatro simuladores:
política de movimiento auto / sin / con animación (`motion.ts`, `DisplayControls`), `value` neutro de las variantes
bajo candado (`ShellHeader`) y la corrección del atajo de Espacio (`useShortcuts`).

Componentes propios del módulo (no extraídos al núcleo porque solo los usa este simulador): diagrama de plan
(`PlanDiagram`), comparador, exploradores de fuentes, plan, transferencia, joins, vigencia, caché, costos,
disponibilidad, seguridad, linaje, híbridas y laboratorio. Si otro simulador los necesitara, el candidato natural a
extraer es `PlanDiagram`.

## Decisiones

- **Sin motor SQL**: la consulta es un `Query` tipado y declarativo; no se interpreta texto ni se usa `eval`. El SQL,
  Python y EXPLAIN que se muestran son ilustrativos y lo dicen.
- **Referencia independiente**: `reference.ts` calcula el resultado con bucles ingenuos y sin compartir código con
  los operadores; las pruebas y el comparador contrastan ambas rutas contra ella.
- **Lo observado frente a lo estimado**: bytes y filas los cuenta el motor; la latencia es una estimación del modelo
  (camino crítico) y se rotula así; los precios son supuestos configurables.
- **Delegación con semántica**: se delega solo lo que el conector admite y lo que no cambia el resultado (incluida la
  diferencia de colación).
- **Fallo frente a cero filas**: una fuente caída no produce un resultado vacío; la política parcial informa
  completitud.
- **Ganchos de prueba**: `window.__dvl_ivf` solo existe en desarrollo o con `VITE_DVL_BENCH=1`; la compilación de
  producción no lo incluye (comprobado en `dist/`).

## Reparto de trabajo

El director técnico (Opus) especificó el simulador, diseñó e implementó el dominio (tipos, catálogo, operadores,
planificador, ejecutor, referencia, vigencia, caché, seguridad, linaje, incidentes, costos, diferencia semántica),
las correcciones del núcleo y la verificación de cada incremento. Un agente de interfaz (Sonnet) implementó, en
incrementos verificados por el director, `code.ts`, `joins.ts`, `pushdownLab.ts` y toda la interfaz (estado,
contenido, componentes, estilos, pruebas de módulo y E2E). Las asignaciones de modelo son las configuradas en los
agentes; el entorno no permite verificarlas de forma independiente.
