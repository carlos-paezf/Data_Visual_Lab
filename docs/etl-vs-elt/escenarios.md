# ETL vs. ELT: escenarios e incidentes

Definidos en `src/simulations/etl-vs-elt/domain/scenario.ts`. Las cifras de este documento salen de ejecutar el
motor y coinciden con las de `tests/etl-domain.test.ts`. Los pasos se numeran como en [motor](motor.md).

## Escenario base (`baseScenario`)

Empresa ficticia de comercio electrónico. Dos lotes transaccionales, cada uno con total de control 4:
`B-WEB-01` (tienda web, JSON) y `B-POS-01` (tiendas físicas, CSV). Importes en COP como texto con punto de
miles; fechas `dd/mm/aaaa`.

| `rid` | Fuente | Transacción | Cliente | Importe | Fecha | Destino final | Regla que lo aparta |
|---|---|---|---|---|---|---|---|
| R01 | web | T001 | C01 | `100.000` | 01/12/2026 | Publicado: V-0001, Bogotá | — |
| R02 | web | T002 | C02 | `50.000` | 01/12/2026 | Publicado: V-0002, Medellín | — |
| R03 | web | T002 | C02 | `50.000` | 01/12/2026 | Duplicado de R02 | `DEDUP_EXACT`, paso 8 |
| R04 | pos | T003 | C01 | `75.000` | 02/12/2026 | Publicado: V-0003, Bogotá | — |
| R05 | pos | T004 | C03 | `-5.000` | 02/12/2026 | Cuarentena (inválido) | `AMOUNT_NON_NEGATIVE`, paso 6 |
| R06 | pos | T005 | C03 | `40.000` | 31/11/2026 | Cuarentena (inválido) | `DATE_VALID`, paso 7 |
| R07 | web | T006 | C99 | `80.000` | 03/12/2026 | Cuarentena (pendiente de revisión) | `FK_CUSTOMER`, paso 10 |
| R08 | pos | T007 | C03 | `55.000` | 03/12/2026 | Publicado: V-0004, Cali | — |

Catálogo de clientes (CRM) y segmentos (API local simulada):

| Fila | Cliente | Ciudad de origen | Ciudad normalizada (v1) | Correo (ficticio) | Segmento |
|---|---|---|---|---|---|
| K01 | C01 | `" bogotá "` | Bogotá | `ana.c01@ejemplo.test` | Frecuente |
| K02 | C02 | `"MEDELLÍN"` | Medellín | `luis.c02@ejemplo.test` | Nuevo |
| K03 | C03 | `"Cali"` | Cali | `sara.c03@ejemplo.test` | sin segmento |

C99 no está en el catálogo. C03 no tiene segmento: R08 se publica con `segment = null`, que no es un error.

Opciones (`DEFAULT_OPTIONS`): `staging: 'transient'`, `keepRaw: true`, `schemaPolicy: 'reject'`,
`nullPolicy: 'quarantine'`, `conflictPolicy: 'quarantine'`, `dedupe: true`, `joinMode: 'validated'`,
`outputGate: true`, `loadStrategy: 'merge'`, `runs: 1`, `failure: null`, `piiControl: 'mask'`, `ruleVersion: 1`.

### Resultado esperado

Igual en ETL y en ELT:

| Magnitud | Valor |
|---|---|
| Registros adquiridos | 8 |
| Publicados | 4: T001, T002, T003, T007 |
| En cuarentena | 3: R05, R06, R07 |
| Duplicados | 1: R03 |
| Descartados (`dropped`) | 0 |
| Valor total | $280.000 |
| Promedio por transacción | $70.000 |
| Bogotá | 2 ventas, $175.000 |
| Medellín | 1 venta, $50.000 |
| Cali | 1 venta, $55.000 |

Conservación: 8 = 4 publicados + 3 en cuarentena + 1 duplicado.

Lo que difiere entre estrategias al final de la ejecución:

| Magnitud | ETL | ELT |
|---|---|---|
| Zona de aterrizaje | staging, 0 filas (purgado tras la carga) | Raw, 8 filas conservadas |
| Registros enviados al motor externo | 8 | 0 |
| Registros enviados al destino | 4 | 8 |

Con `staging: 'persistent'`, ETL también conserva las 8 copias originales.

## Escenario de introducción (`introScenario`)

Capítulo 1. Un solo lote web con total de control 3: R01 (T001, `100.000`), R02 (T002, `50.000`) y R05 (T004,
C03, `-5.000`). Mismo catálogo, mismos segmentos y mismas opciones que el base. Resultado en ambas estrategias:
3 adquiridos, 2 publicados (T001 y T002), 1 en cuarentena (R05, importe negativo), total $150.000.

## Generador del laboratorio (`generateScenario`)

Capítulo 16. `LabParams` y sus límites (`LAB_LIMITS`, `LAB_DEFAULTS`):

| Parámetro | Mínimo | Máximo | Por defecto | Efecto |
|---|---|---|---|---|
| `records` | 4 | 2000 | 24 | Transacciones generadas, antes de añadir duplicados |
| `sources` | 2 | 4 | 3 | 2: tienda web y CRM; 3: además tiendas físicas; 4: además la API de segmentos |
| `pNull` | 0 | 0,5 | 0,05 | Proporción de importes nulos |
| `pDuplicate` | 0 | 0,5 | 0,1 | Proporción de transacciones que se emiten dos veces (copia idéntica) |
| `pBadAmount` | 0 | 0,5 | 0,05 | Proporción de importes negativos |
| `pBadDate` | 0 | 0,5 | 0,05 | Proporción de fechas `31/11/2026` |
| `pOrphan` | 0 | 0,5 | 0,05 | Proporción de transacciones del cliente `C99`, ausente del catálogo |
| `seed` | 1 | 9999 | 7 | Semilla del generador `mulberry32` |

- Clientes del catálogo: `min(12, max(3, ceil(records / 4)))`, con ciudades tomadas en ciclo de una lista de seis
  escritas de forma irregular (` bogotá `, `MEDELLÍN`, `Cali`, `barranquilla`, ` CARTAGENA`, `Bucaramanga `).
- Importes: múltiplos de 5.000 entre 25.000 y 220.000. Fechas válidas: días 01 a 28 de diciembre de 2026.
- Cada transacción consume siempre nueve tiradas del generador, en el mismo orden. Cambiar una probabilidad
  solo altera el atributo que gobierna; el resto del lote queda igual.
- Con `sources ≥ 3`, cada transacción va a `pos` o a `web` con probabilidad 0,5. Con `sources = 4`, uno de cada
  dos clientes recibe el segmento «Frecuente»; con menos, no hay segmentos.
- Identificadores: `R0001…`, `T0001…`, lotes `B-WEB-01` y `B-POS-01`. El total de control de cada lote coincide
  con sus registros.
- Los duplicados se añaden a los `records` pedidos y el conjunto se recorta a `MAX_RECORDS` (2000). Con los
  valores por defecto el escenario tiene 25 registros de origen (16 web y 9 pos).
- La misma semilla y los mismos parámetros dan el mismo escenario. El generador no produce cambios de esquema,
  fallos ni duplicados contradictorios: esos casos se añaden con incidentes u opciones.

## Incidentes (`INCIDENT_IDS`)

Quince, combinables. `withIncidents` los aplica en el orden de esta tabla, sea cual sea el orden de inyección.
Los que añaden un registro lo añaden al primer lote (web) e incrementan su total de control. El efecto indicado
es sobre el escenario base con las opciones por defecto, idéntico en ETL y ELT.

| Id | Cambio en el escenario | Efecto |
|---|---|---|
| `missing-field` | Añade R91 (T091, `30.000`) sin campo de cliente | R91 a cuarentena por `REQUIRED`; 4 filas, $280.000 |
| `null-value` | Añade R92 (T092, C01) con importe nulo | R92 a cuarentena por `REQUIRED`; 4 filas, $280.000 |
| `invalid-date` | Añade R93 (T093, C02) con fecha 30/02/2026 | R93 a cuarentena por `DATE_VALID`; 4 filas, $280.000 |
| `invalid-amount` | Añade R94 (T094, C02) con importe `12,5 mil` | R94 a cuarentena por `AMOUNT_FORMAT` (paso 5); 4 filas |
| `exact-duplicate` | Añade R95, copia de R01 | R95 duplicado de R01; 2 duplicados; 4 filas, $280.000 |
| `conflict-duplicate` | Añade R96, T001 con importe `120.000` | R01 y R96 a cuarentena por `DEDUP_CONFLICT`; 3 filas, $180.000 |
| `unknown-customer` | Añade R97 (T097, `60.000`) del cliente C98 | R97 a cuarentena por `FK_CUSTOMER`; 4 filas, $280.000 |
| `catalog-duplicate` | Añade al catálogo K91: C01, «Soacha» | Paso 9 en advertencia; R01 y R04 a cuarentena por `CATALOG_UNIQUE`; 2 filas, $105.000 |
| `column-rename` | En el último lote (pos), `valor` pasa a `monto_total` | R04, R05, R06 y R08 a cuarentena por `SCHEMA_FIELDS` (paso 3); 2 filas, $150.000 |
| `type-change` | En el primer lote (web), el importe llega como número | R01, R02, R03 y R07 a cuarentena por `SCHEMA_FIELDS`; 0 duplicados; 2 filas (T003, T007), $130.000 |
| `load-failure` | `failure = { stage: 'load', atomic: false, retry: true }` | 15 pasos; tras el fallo, 2 filas ($150.000); tras el reintento con MERGE, 4 filas, $280.000 |
| `rerun` | `runs = 2` | 17 pasos; con MERGE el destino sigue en 4 filas, $280.000 |
| `incomplete-file` | El último lote (pos) pierde sus dos últimos registros; declara 4 | Paso 1 en advertencia; 6 adquiridos; R04 y R05 a cuarentena por `CTRL_COUNT`; 2 filas, $150.000 |
| `rule-change` | `ruleVersion = 2` | La ciudad de K01 pasa a «Bogotá, D. C.»; 4 filas, $280.000; mismas 2 ventas por $175.000 |
| `pii-exposure` | `piiControl = 'none'` | El correo queda en claro en la zona de aterrizaje; la tabla publicada no cambia |

Cuatro incidentes no tocan los datos sino las opciones (`load-failure`, `rerun`, `rule-change`, `pii-exposure`):
equivalen a cambiar esa opción en el panel del docente. Las fichas que ve el docente (causa, componente,
impacto, mitigación) están en `content/incidents.ts`.
