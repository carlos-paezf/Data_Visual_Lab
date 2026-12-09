# Arquitectura · Arquitectura Medallion

Quinto simulador de la plataforma (Fase 6). Identificador `medallion`, clase raíz `.med`, ruta
`src/simulations/medallion/`. Sigue el estándar de [simulation-development-standard.md](../simulation-development-standard.md),
usa el núcleo compartido y no importa nada de los otros simuladores (lo comprueba `tests/extensibility.test.ts`). El
contrato del dominio está en la [especificación](especificacion.md); este documento describe cómo está construido.

## Capas

```
src/simulations/medallion/
├── domain/      puro y determinista: sin React, sin zustand; solo importa shared/random (lab.ts)
├── state/       almacén (zustand), registro de escenarios, vista derivada, estado del laboratorio
├── content/     capítulos (chapters/chNN.ts; ver [capitulos.md](capitulos.md)), preguntas, narrativa, formato, listados de código
├── components/  armazón de la interfaz y 22 vistas registradas en STAGE_VIEWS (13 archivos en components/views/)
├── styles/      med.css y styles/views/*.css, con raíz `.med`
├── app/App.tsx  montaje en SimulationShell
└── index.ts     contrato del módulo (SimulationModule) para el catálogo
```

- **Dominio** (`domain/`): ingestión, reglas, contratos, Silver, gates, Gold, versiones, ejecución, linaje, métricas,
  gobernanza, esquemas, incidentes, laboratorio, oráculo y listados de código. Detalle en [dominio.md](dominio.md) y en los
  documentos temáticos ([contratos](contratos.md), [gates](gates.md), [cuarentena](cuarentena.md),
  [versionado](versionado.md), [reprocesamiento](reprocesamiento.md), [linaje](linaje.md), [gobernanza](gobernanza.md),
  [observabilidad](observabilidad.md), [incidentes](incidentes.md)).
- **Oráculo independiente**: `domain/reference.ts` reimplementa parseo, reglas, deduplicación y agregación sin importar
  el motor (solo datos del escenario y tipos; lo exige una prueba). `domain/labReference.ts` hace lo mismo para el
  laboratorio. Las pruebas contrastan motor y oráculo en v1–v3, cinco políticas y casos aleatorios.
- **Estado** (`state/`): `store.ts` (`useMed`) sanea cada parche (claves conocidas, rangos, ids existentes);
  `scenarios.ts` es el registro declarativo de escenarios y la única puerta entre la interfaz y `domain/scenarios.ts`;
  `scenario.ts` ejecuta un escenario una sola vez por (escenario, opciones) con caché, porque el motor es determinista;
  `view.ts` deriva la vista como función pura de (ejecución, posición); `lab.ts` guarda el estado del capítulo 16.
- **Contenido** (`content/`): `chapters.ts` agrega los 16 módulos `chNN.ts` y documenta el contrato de capítulo;
  `questions.ts` agrega las preguntas (ver [preguntas.md](preguntas.md)) y las claves de elementos del candado (`ELEMENT_KEYS`); `narrative.ts` y
  `format.ts` construyen los textos desde el motor.

## Cómo se muestra una ejecución

`runPipeline(state, request) → { state, run }` produce `run.operations`. La reproducción usa esa lista: la posición lógica
es el número de operaciones aplicadas y `stateAt(run, position)` reconstruye la vista (ubicación de cada registro,
contadores, última operación). No hay reloj de eventos discretos ni `Kernel`: ir y volver da el mismo resultado. Un capítulo
declara variantes (escenario del registro más opciones); la primera abre el capítulo.

Los capítulos 1 a 5 usan el diagrama de capas con la narrativa de la operación. Los demás abren una vista propia
registrada en `components/views/index.ts` (`STAGE_VIEWS`); un capítulo nombra su vista en `stage`/`stages` y `Stage` la
ofrece como pestaña. Una prueba comprueba que cada vista declarada exista.

| Familia de vistas | Ids |
|---|---|
| Diagrama | `diagram` |
| Contratos, gates, cuarentena | `contract`, `gate`, `quarantine` |
| Incremental e idempotencia | `inc-flow`, `inc-protections`, `inc-identity`, `inc-code` |
| Esquemas | `schema` |
| Versionado | `ver-compare`, `ver-actions`, `ver-times`, `ver-code` |
| Reprocesamiento y productos | `bf-changes`, `bf-params`, `bf-lifecycle`, `bf-code`, `prod-explorer` |
| Linaje, gobernanza, observabilidad | `lineage`, `governance`, `observability` |
| Laboratorio | `lab` |

## Núcleo compartido

| Uso | Componente del núcleo | Cómo |
|---|---|---|
| Armazón, cabecera, controles | `SimulationShell`, `ShellHeader`, `ShellControls` | Reutilizado; sin cambios de contrato en la fase salvo el objetivo en dos líneas (R3-01) |
| Reproducción por operaciones | `createStepPlayback` | `steps` = operaciones de la ejecución; el capítulo 16 no usa transporte |
| Modos y candado | `createModeSession('medallion')` | Reutilizado; la clave de sesión es `dvl:medallion:eval` |
| Preguntas | `QuestionCard`, contrato `QuestionContent` | `MedQuestion` añade `chapter`, `objective`, `context`, `demo`, `evidence`, `reveals` |
| Código | `CodeListing` | SQL, pandas, PySpark y YAML ilustrativos |
| Panel docente | `TeacherPanel`, `QuestionList` | Secciones Preguntas, Notas y Laboratorio |
| Movimiento | `useReducedMotion`, `sanitizeMotion` | Automático, sin animación o con animación |
| Aleatoriedad | `shared/random` | `createRng` y `deriveSeed` en el generador del laboratorio |
| Glosario | `shared/glossary` | 62 términos del módulo (`modules` incluye `medallion`) |

Componentes propios del módulo (no extraídos): `Diagram`, `NarrativeCard`, `MetricsPanel`, `RecordInspector`, `SidePanel`,
`TeacherDrawer`, `ChapterClosing` y las 22 vistas registradas. Decisiones de extracción de la especificación: `mulberry32`, `createRng`
y `deriveSeed` se **extrajeron** a `src/shared/random/rng.ts` (cuatro copias idénticas bit a bit; valores dorados en
`tests/shared-random.test.ts`); `PlanDiagram` de IvF y la vista de linaje **no se extrajeron** (contratos distintos, sin
segundo consumidor demostrado). Los cambios del núcleo propios de la fase están en [nucleo-compartido.md](../nucleo-compartido.md).

## Decisiones de diseño

- **Capas lógicas**: Bronze, Silver y Gold son organización lógica de los datos; el simulador no modela almacenamiento,
  nube ni costos de infraestructura (se declara en el capítulo 1).
- **Todo es dato validado**: reglas, contratos, concesiones y peticiones se validan como configuración; no hay `eval` ni
  código de usuario. Una configuración inválida produce una ejecución `failed` con `invalid-config`, sin tocar el lago.
- **Publicación atómica**: Gold se calcula como candidato y la publicación vigente solo cambia si el gate `gold→consumo`
  autoriza y la escritura termina.
- **No disponible no es cero**: una métrica de una ejecución fallida o bloqueada es `null` con motivo ([observabilidad.md](observabilidad.md)).
- **Cifras desde el motor**: la interfaz no escribe cifras a mano; las de la prosa de los capítulos se comprueban contra el
  motor en `tests/medallion-content.test.ts`.
- **Ganchos de prueba solo en desarrollo**: registra `window.__dvl_med` (`{ store, playback, modes }`, `state/store.ts`) y `window.__dvl_lab` (`{ store }`, `state/lab.ts`), solo con `import.meta.env.DEV` o `VITE_DVL_BENCH=1`; ausentes de la compilación normal. No existe `window.__dvl_medallion`. Los E2E de Medallion usan `__dvl_med` y la interfaz (`data-testid`).
- **Carga diferida**: `load: () => import('./app/App')`; no aumenta el peso inicial de la biblioteca.
- **Estado de catálogo**: la entrada pasó de `planned` a `available` cuando la experiencia vertical recorrió el escenario
  completo y pasaron las pruebas de plataforma (`src/platform/catalog.ts`).

## Reparto de trabajo

La dirección técnica (Opus) redactó la especificación, decidió los diseños de los incrementos y validó cada entrega. Agentes
Sonnet implementaron el dominio, la interfaz, el contenido y las correcciones por incremento; un agente Haiku hizo los
inventarios de apoyo; cuatro revisiones independientes (R1 Data Engineering, R2 Quality y Governance, R3 Frontend,
Pedagogía y Rendimiento, R4 QA adversarial) las hicieron agentes Sonnet sin participación en la implementación. La
asignación de modelo es la configurada en los agentes y el entorno no permite verificarla de forma independiente. El
historial está en la [bitácora](bitacora.md) y los [hallazgos](hallazgos.md).
