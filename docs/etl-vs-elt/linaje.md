# ETL vs. ELT: linaje

Código en `src/simulations/etl-vs-elt/domain/lineage.ts`. Es un linaje con alcance pedagógico: un grafo dirigido
de dependencias por capas, calculado a partir de la traza. No es un catálogo de datos ni se almacena: se
recalcula en cada paso con `lineageOf`. La firma está en [contratos](contratos.md); los tipos de la traza, en
[dominio](dominio.md).

## De dónde sale la información

El motor ya deja en la traza todo lo que el linaje necesita; `lineageOf` solo lo recorre:

| Dato | Dónde está |
|---|---|
| Fuente y lote de un registro | `Rec.sourceId`, `Rec.batchId` |
| Operaciones que tocaron un registro | `OpResult.affected` |
| Valor anterior y posterior, regla y versión | `CellChange` en `Rec.changes` y `OpResult.changes` |
| Motivo por el que un registro no se publicó | `Rec.issue` |
| Fila de catálogo usada en el JOIN | `Rec.catalogKey` y `CatalogState.original` |
| Registro del que procede una fila de destino | `TargetRow.rid` |
| Ciudad de cada fila publicada | `TargetRow.city` |

## Tipos de selección (`LineageSelection`)

| `type` | Parámetro | Registros que entran en el grafo | Operaciones mostradas |
|---|---|---|---|
| `indicator` | `id`: `total`, `average` o `city:<ciudad>` | Los que tienen filas publicadas que alimentan el indicador (`contributorsOf`) | Todas las que los tocaron |
| `record` | `rid` | Ese registro | Todas las que lo tocaron |
| `column` | `column` de `COLUMN_LINEAGE` | Los publicados | Solo las de esa columna |
| `rule` | `ruleId` | Los que tienen una incidencia o un cambio de esa regla | Solo las que aplican esa regla |
| `table` | `analytics` o `quarantine` | Los publicados o los que están en cuarentena | Todas las que los tocaron |

La selección inicial del módulo es `{ type: 'indicator', id: 'total' }`.

## Capas del grafo (`LineageGraph`)

`LineageGraph = { title, layers, edges, rules, contributors }`. `layers` tiene siempre cinco listas, en orden de
flujo; cada nodo es `{ id, kind, label, detail }`.

| Capa | `kind` | Nodos | Formato de `id` |
|---|---|---|---|
| 1 | `source` | Fuentes: tienda web, tiendas físicas, CRM | `src:web`, `src:pos`, `src:crm` |
| 2 | `origin` | Registros de origen y filas de catálogo | `rec:R01`, `cat:K01` |
| 3 | `op` | Operaciones, ordenadas por índice | `op:<índice>` |
| 4 | `target` | Filas de destino, o el destino alternativo del registro | `tgt:V-0001`, `out:<estado>:<rid>` |
| 5 | `indicator` | Ventas por ciudad y valor total | `ind:city:<ciudad>`, `ind:total` |

Cómo se construyen las aristas:

- Fuente → registro → cadena de operaciones que lo tocaron, en orden → fila o filas de destino → indicadores.
- Un registro sin fila de destino termina en un nodo `out:` con la etiqueta «Cuarentena», «Duplicado de R02» o
  «Descartado sin registro», y el nombre de la regla como detalle.
- Si el registro se enriqueció con el catálogo: CRM → fila de catálogo → `clean-catalog` → `enrich`. El detalle
  de la fila de catálogo muestra el valor original y el normalizado (`« bogotá » → «Bogotá»`).
- Los duplicados apartados forman parte de la procedencia del registro que prevaleció: se añaden como nodos de
  origen unidos a `dedupe` (relación muchos a uno).
- Una fila multiplicada por un JOIN conserva el vínculo con su registro: un `rec:` con dos `tgt:` (uno a muchos).
- Los nodos de indicador solo aparecen cuando ya se ha ejecutado `aggregate`.

`rules` lista las reglas aplicadas a los registros del grafo, cada una con su versión (la mayor observada).
`contributors` son los `rid` de los registros seleccionados.

## Linaje de columnas (`COLUMN_LINEAGE`)

Tabla estática: de qué campos de origen sale cada columna de `analytics.ventas` y por qué operaciones pasa.

| Columna | Campos de origen | Operaciones |
|---|---|---|
| `transaction_id` | `web.order.id`, `pos.id_venta` | `standardize`, `dedupe`, `check-output` |
| `customer_id` | `web.order.customer.id`, `pos.cod_cliente` | `standardize`, `check-customer` |
| `amount` | `web.order.total`, `pos.valor` | `standardize`, `cast-amount`, `check-amount` |
| `date` | `web.order.createdAt`, `pos.fecha` | `standardize`, `cast-date` |
| `city` | `crm.clientes.city` | `clean-catalog`, `check-customer`, `enrich` |
| `segment` | `api.segmentos.segment` | `enrich` |

Con una selección de columna, el grafo solo incluye la rama del catálogo si la columna es `city`.

## Contribuyentes (`contributorsOf`)

`contributorsOf(state, indicator)` devuelve los `rid`, sin repetir, de las filas publicadas que alimentan un
indicador: todas para `total` y `average`; las de esa ciudad para `city:<ciudad>` (las filas sin ciudad
responden a `city:(sin ciudad)`). En el escenario base, al final de la ejecución:

| Indicador | Contribuyentes |
|---|---|
| `total` | R01, R02, R04, R08 |
| `city:Bogotá` | R01, R04 |

Para `city:Bogotá`, `tests/etl-domain.test.ts` comprueba las capas: fuentes `src:crm`, `src:pos`, `src:web`;
origen `cat:K01`, `rec:R01`, `rec:R04`; indicadores `ind:city:Bogotá` e `ind:total`; y la regla
`CITY_NORMALIZE` en versión 1.

## Vista Linaje

Componente `LineageLens` (`components/lenses/IntegrationLenses.tsx`). Es la vista que abre el capítulo 12 y está
disponible como pestaña «Linaje» en los demás capítulos que recorren el pipeline.

- Conmutador de tubería (ETL o ELT): el grafo se calcula sobre la traza de la tubería elegida y hasta el paso
  actual. En el paso 0 no hay nada que rastrear.
- Dos desplegables: tipo de selección (Indicador, Registro, Columna, Regla, Tabla) y elemento.
- Cabecera con el título del grafo y la lista de registros de origen contribuyentes.
- Una columna por capa con nodos, cada uno un botón. Al pulsar un nodo se resaltan sus nodos relacionados aguas
  arriba y aguas abajo, y el resto se atenúa. El resaltado se pierde si el grafo deja de contener ese nodo.
- Pie con las reglas aplicadas y su versión.
- Con una selección de columna, una línea adicional enumera sus campos de origen.

## Límites

- El grafo se dibuja como listas de nodos por capa; las aristas no se trazan como líneas. La relación entre
  nodos se ve al seleccionar uno.
- Las operaciones de extracción y de aterrizaje (`extract`, `land`, `rerun`) no aparecen como nodos; tampoco las
  omitidas. La fuente se une directamente al registro.
- No hay nodo para el promedio: la selección `average` usa los mismos contribuyentes y nodos que `total`.
- No hay nodo de fuente para la API de segmentos, aunque `COLUMN_LINEAGE` cite `api.segmentos.segment`.
- El linaje de columna es declarativo (`COLUMN_LINEAGE`), no se deduce de la traza.
- Cada capa muestra como máximo 50 nodos (`MAX_ROWS`) e indica cuántos quedan fuera; el desplegable de registros
  ofrece los 200 primeros. El cálculo sí incluye todos: con 2000 registros, el linaje del total conserva todos
  los contribuyentes y no duplica aristas (`tests/etl-module.test.ts`).
- El linaje describe una ejecución en memoria. No hay historial entre ejecuciones ni entre sesiones.
