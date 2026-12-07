# ETL vs. ELT: motor de ejecución

Secuencia determinística de operaciones tabulares por conjunto. Código en
`src/simulations/etl-vs-elt/domain/engine.ts`. No hay tiempo simulado ni eventos discretos: el motor no usa
`src/shared/simulation/`. Firmas y garantías en [contratos](contratos.md); reglas en [reglas](reglas.md).

ETL y ELT aplican las mismas reglas a los mismos datos y en el mismo orden lógico. Cambia dónde se ejecuta cada
operación y cuándo cruzan los datos la frontera del destino analítico.

## Plan de operaciones (`planOf`)

`planOf(options)` devuelve la lista de operaciones. Depende solo de las opciones, no de la estrategia, de modo
que las dos tuberías tienen siempre el mismo número de pasos. Sin fallos ni segunda ejecución son 14:

| Paso | `OpKind` | Fase ETL | Dónde (ETL) | Fase ELT | Dónde (ELT) |
|---|---|---|---|---|---|
| 1 | `extract` | E | Conectores de extracción, fuera del destino | E | Igual |
| 2 | `land` | E | Área de staging, fuera del destino | L | Destino analítico: zona Raw |
| 3 | `standardize` | T | Motor de transformación externo | T | Dentro del destino analítico (SQL) |
| 4 | `check-required` | T | Motor externo | T | Dentro del destino |
| 5 | `cast-amount` | T | Motor externo | T | Dentro del destino |
| 6 | `check-amount` | T | Motor externo | T | Dentro del destino |
| 7 | `cast-date` | T | Motor externo | T | Dentro del destino |
| 8 | `dedupe` | T | Motor externo | T | Dentro del destino |
| 9 | `clean-catalog` | T | Motor externo | T | Dentro del destino |
| 10 | `check-customer` | T | Motor externo | T | Dentro del destino |
| 11 | `enrich` | T | Motor externo | T | Dentro del destino |
| 12 | `check-output` | V | Motor externo | V | Dentro del destino |
| 13 | `load` | L | Destino analítico: tabla de ventas | L | Destino analítico: publicación de la tabla de ventas |
| 14 | `aggregate` | C | Destino analítico: consulta de los indicadores | C | Igual |

- Las fases son `E` (Extract), `T` (Transform), `L` (Load), `V` (validación de salida) y `C` (consumo).
- La diferencia entre estrategias está en `OpResult.inDestination`: en ETL solo `load` y `aggregate` se
  ejecutan dentro del destino; en ELT, todo desde `land`.
- En ELT hay dos operaciones de fase `L`: `land` (carga de los originales en Raw) y `load` (publicación de la
  tabla analítica). Sus títulos difieren: «Dejar en staging» / «Cargar en la zona Raw» y «Cargar en el destino
  analítico» / «Publicar la tabla analítica».
- Operaciones que pueden quedar `skipped` por configuración: `land` en ETL con `staging = 'none'`, `dedupe` con
  `dedupe = false` y `check-customer` con `joinMode` distinto de `validated`.
- `land` aplica el control del dato personal (`piiControl`) al correo del catálogo: lo enmascara, lo vacía o lo
  deja en claro. En ETL sin staging la operación se omite, pero el control se aplica igualmente en la memoria
  del motor.

## Estados precalculados

`runPipeline` aplica el plan una vez y guarda el estado tras cada operación: `states[0]` es el estado inicial
(sin registros, catálogo sin normalizar, zona de aterrizaje `none`, destino vacío) y `states[k]` el estado tras
`k` operaciones. Cada estado es un objeto nuevo; el borrador mutable solo vive dentro de la función que aplica
una operación.

Avanzar, retroceder y saltar son lecturas de `states[k]`. No hay historial que reconstruir ni checkpoints.

Cada `OpResult` registra `inputCount` (registros `active` antes de la operación) y `outputCount` (registros
`active` después; en `load` se suman los `published`), además de `affected`, `changes`, `issues`, `facts` y
`note`.

`transferred` cuenta los registros que cruzan la red: en ETL, `extract` fija `toEngine` y `load` suma a
`toDestination` las filas insertadas y actualizadas; en ELT, `land` fija `toDestination` con todos los
registros adquiridos y `toEngine` queda en 0.

## Fallo y reintento (`Options.failure`)

`failure.stage` señala la operación que falla: `extract` → `extract`, `transform` → `cast-date`, `load` → `load`.
Si `failure.retry` es `true`, el plan inserta una operación `retry` justo después (15 pasos en total).

| Etapa | Qué hace la operación fallida | Qué hace el reintento |
|---|---|---|
| `extract` | Con más de un lote, adquiere solo el primero; con uno, ninguno | Lee todas las fuentes; no vuelve a adquirir un `rid` ya conocido |
| `transform` | No modifica ningún registro; `facts.reinicio` indica el punto de reinicio | Ejecuta `cast-date`. En ETL con `staging = 'none'` suma de nuevo todos los registros a `toEngine` |
| `load`, `atomic = true` | El destino queda como estaba | Envía el lote completo con la estrategia de carga |
| `load`, `atomic = false` | Escribe la primera mitad de las filas (`Math.ceil(n / 2)`) y marca esos registros como `published` | Devuelve los publicados a `active` y envía el lote completo |

Punto de reinicio de un fallo de transformación: la zona Raw (ELT), el área de staging (ETL con staging) o las
fuentes (ETL sin staging).

Sin reintento, el estado queda `halted` con `kind: 'failure'` y `stage` igual a la etapa que falló. Con el
pipeline detenido, las operaciones siguientes quedan `skipped`, salvo `aggregate` y `rerun`. Un `retry` también
se omite si la ejecución ya estaba detenida (por ejemplo, por la puerta de salida): solo reintenta una operación
que llegó a ejecutarse y falló. `aggregate` se calcula siempre sobre lo que haya en el destino: tras una carga
parcial sin reintento muestra el total parcial.

Cada reintento ejecutado suma 1 a `retries`.

## Puerta de validación de salida (`outputGate`)

`check-output` calcula las filas que saldrían hacia el destino y comprueba dos condiciones:

- **Unicidad**: ninguna `transaction_id` aparece más de una vez entre las filas salientes.
- **Conciliación**: ningún registro está en estado `dropped`.

Si ambas se cumplen, la operación queda `ok`. Si alguna falla:

- con `outputGate = true`, la operación queda `failed`, el estado pasa a `halted` con `kind: 'gate'`, `load` se
  omite y el destino queda vacío;
- con `outputGate = false`, queda `warning` y la carga se ejecuta igualmente.

`check-output` no aparta registros: solo bloquea o avisa.

## Estrategias de carga (`applyLoad`)

| `loadStrategy` | Comportamiento | Segunda carga del mismo lote |
|---|---|---|
| `merge` | Actualiza la fila cuya `transaction_id` ya existe (conserva su `targetId`) e inserta las nuevas. Si el lote trae una clave repetida, no escribe nada y devuelve `error` | Mismas filas; 0 insertadas |
| `append` | Añade todas las filas con identificadores nuevos | Duplica las filas |
| `overwrite` | Sustituye la tabla por el lote; los identificadores vuelven a empezar en `V-0001` | Mismo contenido |
| `insert` | Si alguna clave ya existe en el destino o se repite en el lote, no escribe nada y devuelve `error` | Error por clave primaria duplicada |

Un `error` de `insert` o de `merge` deja la operación `failed` y el estado `halted` (`kind: 'failure'`,
`stage: 'load'`). El caso de `merge` aparece cuando un JOIN sin validar multiplica filas y la puerta de salida
está desactivada.

Tras una carga correcta se purga la zona de aterrizaje (`landing.rows = 0`) si no es persistente: en ETL con
`staging = 'transient'` y en ELT con `keepRaw = false`.

## Segunda ejecución (`runs = 2`)

El plan añade tres operaciones al final: `rerun`, `load` y `aggregate` (17 pasos; 18 si además hay reintento).

- `rerun` (fase E) marca todos los registros con `runId = 'RUN-2'`, devuelve los `published` a `active` y pone
  `runs = 2`. Levanta una detención por fallo de carga; una detención por la puerta de salida se mantiene.
- Si la primera ejecución se detuvo por un fallo de extracción o de transformación sin reintento, `rerun` queda
  `skipped`: no hay un lote transformado que volver a cargar.
- No se vuelven a aplicar las transformaciones ni se cuentan transferencias nuevas en `toEngine`: las reglas son
  determinísticas y el motor reutiliza el lote ya transformado. Lo que se observa es el efecto de volver a
  cargarlo.
- El segundo `load` escribe con `runId = 'RUN-2'` sobre la tabla que dejó la primera ejecución. El resultado
  depende de la estrategia de carga (tabla anterior).

## Determinismo

- El motor no usa reloj ni aleatoriedad. La única fuente pseudoaleatoria del módulo es el generador del
  laboratorio (`mulberry32` con semilla), que actúa antes del motor (ver [escenarios](escenarios.md)).
- El orden de adquisición es el orden de `rid`, no el de los lotes: decide la precedencia entre duplicados.
- Los incidentes se aplican en el orden de `INCIDENT_IDS`, no en el de inyección.
- Cambiar una opción, una variante, un incidente o una corrección no parchea la traza: se vuelve a ejecutar
  `compare` sobre el escenario nuevo.
