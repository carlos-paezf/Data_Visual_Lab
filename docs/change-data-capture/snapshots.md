# Snapshot inicial y transición al log

Código: `domain/logCdc.ts`, `domain/l2-snapshot.ts`, `domain/code/l2.ts`. Capítulo 7 (variantes `consistent-cut`, `fuzzy-from-start`, `fuzzy-append`, `fuzzy-from-end`, `restart`, `resume-without-cut`, `log-only`). Especificación: D.6.
Incidentes 1 y 2 ([incidentes.md](incidentes.md)).

Un conector que arranca sobre una tabla con datos necesita un estado de partida (**snapshot**, eventos `operation = 'r'`) y luego continúa con el log. La corrección depende de **dónde** empieza el log respecto del snapshot.

| `snapshot.mode` | Qué hace | Resultado en el guion base |
|---|---|---|
| `consistent-cut` (correcto) | Lee el estado confirmado a la posición `L` (lectura consistente tipo MVCC) y el log continúa desde `L + 1` | 5 filas, 290.000 COP, 0 divergencias |
| `fuzzy-from-start` | Lee fila a fila mientras otras transacciones confirman; el streaming parte de la posición del **inicio**: hay solapamiento | Con `versioned-upsert` converge (5 filas, 290.000); con `append` duplica (7 filas, 455.000, +165.000 COP; T001 y T002 `duplicate`) |
| `fuzzy-from-end` (antipatrón) | El streaming parte del **final** del snapshot: un cambio confirmado sobre una fila ya leída se pierde | 4 filas, 240.000, −50.000 COP: T001 `different`, T009 `missing` (incidente 2) |
| `none` | Sin snapshot: solo log (variante `log-only`, R1-02) | 4 filas, 235.000, −55.000 COP: T007 `missing` (la fila inicial nunca se emitió) |

Interrupción (incidente 1, `snapshot.interruptAfterRows`, `onInterrupt`):

- `restart` (correcto): vuelve a empezar con un corte nuevo; las claves del intento anterior ausentes del corte nuevo se eliminan del destino (aplicación como reemplazo, R4-01). Resultado: 5 filas, 290.000 COP.
- `resume-without-cut` (antipatrón): continúa con filas leídas en otro corte sin registrarlo. Resultado: 4 filas, 255.000, −35.000 COP: T002 `different` y T008 `missing`.

Cifras medidas con el motor en el guion `base` y las variantes del capítulo 7: las lecturas lentas (`consistent-cut`, `fuzzy-*`) usan `snapshot: { startAt: 19000, rowIntervalMs: 8000 }`; la interrupción (incidente 1, variantes `restart` y `resume-without-cut`) usa `{ startAt: 9000, rowIntervalMs: 1000, interruptAfterRows: 2, restartDelayMs: 22000 }`.

Operaciones: `snapshot.start`, `snapshot.row`, `snapshot.interrupt`, `snapshot.resume`, `snapshot.end`; eventos `r` con `snapshotLsn` y `logPosition = null`.
El `Run` de la variante `consistent-cut` tiene 71 operaciones (la ejecución de CDC con la configuración por defecto tiene 75: la variante usa otro `startAt` e intervalo de lectura).

## Declarado

Los conectores reales usan protocolos distintos (bloqueos, snapshot exportado, snapshot incremental con marcas de agua tipo DBLog); el simulador no reproduce ninguno. `consistent-cut` se relaciona, sin afirmarlo idéntico, con un slot creado con snapshot exportado; las variantes `fuzzy` se rotulan como antipatrones didácticos (A11).
