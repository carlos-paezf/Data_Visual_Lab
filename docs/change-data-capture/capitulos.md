# Capítulos · Carga completa, carga incremental y CDC

Generado desde el código. No lo edite a mano: regénerelo con `UPDATE_CDC_DOCS=1 npx vitest run cdc-docs`.

| Cap. | Título | Estado | Vistas | Variantes | Preguntas |
|---|---|---|---|---|---|
| 1 | Fundamentos | disponible | Comparador de estrategias, Diagrama, Matriz de reconciliación | `base` (base) | 3 |
| 2 | Cambios operacionales | disponible | Diagrama, Transacciones | `base` (base), `aborted` (aborted) | 3 |
| 3 | Full Load | disponible | Full Load, Diagrama, Comparador de estrategias, Matriz de reconciliación | `atomic` (ties), `append` (ties), `fail` (ties) | 3 |
| 4 | Incremental Load | disponible | Incremental, Diagrama, Comparador de estrategias, Matriz de reconciliación | `strict` (base), `ties` (ties), `skip` (base), `long-tx` (long-tx) | 4 |
| 5 | Mecanismos de CDC | disponible | Mecanismos, Diagrama, Comparador de estrategias, Matriz de reconciliación | `polling` (aborted), `triggers` (aborted), `log` (aborted) | 3 |
| 6 | Transaction Log | disponible | Log Explorer, Diagrama | `base` (base), `aborted` (aborted), `as-read` (aborted) | 4 |
| 7 | Snapshot inicial | disponible | Snapshot Inspector, Matriz de reconciliación, Diagrama | `consistent-cut` (base), `fuzzy-from-start` (base), `fuzzy-append` (base), `fuzzy-from-end` (base), `restart` (base), `resume-without-cut` (base), `log-only` (base) | 5 |
| 8 | Eventos de cambio | disponible | Change Event Inspector, Diagrama | `full` (base), `key-only` (base) | 4 |
| 9 | Eliminaciones | disponible | Eliminaciones, Diagrama, Comparador de estrategias, Matriz de reconciliación | `none` (base), `soft` (base), `tombstone` (base), `cdc` (base) | 3 |
| 10 | Ordenamiento | disponible | Ordenamiento, Recovery Timeline, Matriz de reconciliación | `in-order` (base), `duplicate` (base), `reorder` (hotkey), `ties` (ties), `reinsert` (reinsert) | 4 |
| 11 | Checkpoints e idempotencia | disponible | Checkpoint Explorer, Recovery Timeline, Matriz de reconciliación | `after-persist` (base), `before-commit` (base), `before-persist` (base), `restart` (base) | 4 |
| 12 | Atomicidad | disponible | Transaction Boundary Viewer, Recovery Timeline, Matriz de reconciliación | `atomic` (base), `crash-between` (base), `same-transaction` (base), `checkpoint-early` (base) | 4 |
| 13 | Evolución de esquemas | disponible | Esquemas, Diagrama, Matriz de reconciliación | `optional` (base), `required` (base), `type` (base), `rename` (base), `drop` (base) | 3 |
| 14 | Retención y recuperación | disponible | Retención y recuperación, Checkpoint y retención, Diagrama, Matriz de reconciliación | `short` (base), `long` (base), `recovery` (base) | 3 |
| 15 | Reconciliación y gobernanza | disponible | Matriz y diferencia, Gobernanza | `inc-sin-borrados` (base), `edicion-manual` (base), `append-duplicado` (base), `bloqueo-esquema` (base) | 4 |
| 16 | Laboratorio experimental | disponible | Laboratorio | `referencia` (base) | 4 |
