# Contratos de datos · Arquitectura Medallion

Código: `domain/contracts.ts`, `domain/rules.ts`, `domain/schema.ts`; vista del capítulo 6 en `components/views/ContractView.tsx`.
Un contrato es un **dato versionado** entre un productor y un consumidor. Se valida como configuración y no se ejecuta: el
simulador no interpreta código de usuario.

## Qué contiene un `DataContract`

`id`, `version`, `gate`, `producer`, `consumer`, `owner`, `dataset`, `schema` (campos con tipo, obligatoriedad y nulabilidad),
`keys`, `rules` (referencias a reglas por id), `thresholds`, `validFrom` (y `validTo?`), `frequency`, `compatibility`
(`backward` | `forward` | `full` | `none`), `classification` (`public` < `internal` < `restricted`), `treatment`,
`promotionCondition` y `publicationCondition`. Cada **condición** declara un `id`, un `type` (`technical-contract`,
`business-rule`, `quality-expectation`, `sla`, `acceptance`), una `severity` (`blocking`, `error`, `warning`), una comprobación
(`check`) de un enumerado cerrado y, si aplica, el nombre del umbral del contrato que la parametriza.

## Los cuatro contratos v1.0

| Contrato | Gate | Productor → consumidor | Dueño | Compatibilidad |
|---|---|---|---|---|
| `C-INGESTA-BRONZE` | `ingest→bronze` | fuentes → bronze | ingenieria-de-datos | backward |
| `C-BRONZE-SILVER` | `bronze→silver` | bronze → silver | ingenieria-de-datos | backward |
| `C-SILVER-GOLD` | `silver→gold` | silver → gold | analitica | backward |
| `C-GOLD-CONSUMO` | `gold→consumo` | gold → consumidores-autorizados | analitica | backward |

Todos tienen clasificación `internal` y vigencia desde `2026-12-01`. Condiciones de conjunto:

| Contrato | Condición | Tipo | Severidad | Comprobación y umbral |
|---|---|---|---|---|
| `C-INGESTA-BRONZE` | `IB-ESQUEMA` | contrato técnico | blocking | La carga trae todos los campos del esquema |
| `C-BRONZE-SILVER` | `BS-CATALOGO` | condición de aceptación | blocking | Existe evidencia del catálogo de clientes |
| `C-SILVER-GOLD` | `SG-FILAS` | expectativa de calidad | blocking | Filas aceptadas ≥ `minRows` (1) |
| `C-SILVER-GOLD` | `SG-CONSERVACION` | contrato técnico | blocking | Originales = aceptados + rechazados + duplicados + retenidos |
| `C-SILVER-GOLD` | `SG-ESQUEMA` | contrato técnico | blocking | Las filas de Silver cumplen `SILVER_SCHEMA` |
| `C-SILVER-GOLD` | `SG-RECHAZO` | expectativa de calidad | warning | Tasa de rechazo ≤ `maxRejectRate` (0,5) |
| `C-GOLD-CONSUMO` | `GC-RECONCILIACION` | contrato técnico | blocking | Total de Gold = suma de los importes que contribuyen |
| `C-GOLD-CONSUMO` | `GC-ESQUEMA` | contrato técnico | blocking | Las filas cumplen el esquema del contrato |
| `C-GOLD-CONSUMO` | `GC-COBERTURA` | SLA | warning | Cobertura (aceptados / originales) ≥ `minCoverage` (0,5) |
| `C-GOLD-CONSUMO` | `GC-COBERTURA-FUENTES` | SLA | error | Fuentes que entregaron ≥ `minSourceCoverage` (1) |
| `C-GOLD-CONSUMO` | `GC-CLASIFICACION` | condición de aceptación | blocking | Ninguna columna expuesta supera la clasificación autorizada |

`C-BRONZE-SILVER` referencia siete reglas: `R-OBLIGATORIOS`, `R-IMPORTE-FORMATO`, `R-IMPORTE-NO-NEGATIVO`, `R-FECHA-ESTRICTA`,
`R-CIUDAD-NORMALIZADA`, `R-REFERENCIAL-CLIENTE` y `R-DEDUP-TXN`. Esquemas: `DATASET_SCHEMAS` (Bronze, todo texto, con `canal` y los
atributos restringidos como campos opcionales), `SILVER_SCHEMA` (con `customerToken`) y `GOLD_CITY_SCHEMA` (`city`, `transactions`, `total`).

## Reglas (`rules-v1` y `rules-v2`)

| Regla | Tipo (`kind`) | Severidad | Qué exige |
|---|---|---|---|
| `R-OBLIGATORIOS` | `required` | error | `txn`, `cliente`, `importe` y `fecha` presentes |
| `R-IMPORTE-FORMATO` | `parse-amount` | error | Entero con «.» como separador de miles (`100.000`) |
| `R-IMPORTE-NO-NEGATIVO` | `non-negative` | error | Importe ≥ 0 (las devoluciones quedan fuera del caso) |
| `R-FECHA-ESTRICTA` | `strict-date` | error | Fecha `dd/mm/aaaa` existente en el calendario (una corrección admite también `aaaa-mm-dd`) |
| `R-CIUDAD-NORMALIZADA` | `normalize-city` | error | Ciudad no vacía en el catálogo; se normaliza («bogotá» → «Bogotá») |
| `R-REFERENCIAL-CLIENTE` | `referential` | **blocking** | El cliente existe en el catálogo |
| `R-DEDUP-TXN` | `dedupe-business-key` | warning | Una fila por clave de negocio (`txn`) |

`rules-v2` añade `R-IMPORTE-MINIMO` (`amount-min`, severidad error, importe mínimo 50.000 inclusive, versión 2); las demás
conservan versión y definición. `diffRules(v1, v2)` lo describe como una regla añadida y ninguna retirada o modificada.

## Contratos 2.0

`CONTRACTS_V2` entra en vigor el `2026-12-05` y cambia solo lo siguiente (`diffContracts`):

- los cuatro suben a la versión `2.0`;
- `C-BRONZE-SILVER` añade la regla `R-IMPORTE-MINIMO`, exige `customerToken` (antes opcional) y declara `canal` opcional;
- `C-SILVER-GOLD` hace lo mismo con su esquema (`customerToken` obligatorio y `canal` opcional);
- los umbrales y las condiciones no cambian.

El manifiesto de cada versión de Gold conserva las versiones de contrato con que se produjo (`contractVersions`).

## Validación y garantías

`validateContractSet` exige un contrato por gate, esquemas bien formados, condiciones de un enumerado cerrado, umbrales numéricos
finitos no negativos (las proporciones entre 0 y 1) y referencias existentes a reglas y a umbrales. Dos reglas protegen la
gobernanza (R2-02): el contrato `gold→consumo` debe conservar `GC-CLASIFICACION` como condición bloqueante y no puede autorizar la
clasificación `restricted` a sus consumidores. Una comprobación con umbral sin `threshold` declarado se rechaza al validar y, si
llegara a evaluarse, queda `insufficient-evidence` en lugar de caer a un valor permisivo (R2-13).

`validateExceptionGrants` valida las concesiones como dato: gate válido, regla o condición existente, motivo y un `authorizedBy` que
sea un rol conocido con autoridad para `authorize-exception` (Data Owner o Data Steward). Ver [gates.md](gates.md).

## Evolución de esquemas

`evaluateSchemaChange(contrato, cambio, consumidores)` decide `compatible`, `migration` o `blocking` para siete cambios
(columna opcional, columna obligatoria, cambio de tipo, renombramiento, eliminación, campo anidado y esquema incompatible)
según el modo de compatibilidad, el formato de la fuente (CSV no admite anidamiento), las claves del contrato y las columnas
de cada consumidor (un consumidor con `strictSchema` se rompe ante columnas nuevas; uno con alias no se rompe al renombrar).
Cada cambio se evalúa contra la versión del contrato **anterior** al cambio. Ejemplos del capítulo 10: columna opcional `canal`
→ compatible; `canal` obligatoria sin valor por defecto → migración; `importe` de texto a decimal → migración con `CAST`;
renombrar `cliente` → migración con alias, o bloqueante si un consumidor la usa sin alias; eliminar `fecha` usada por
`ventas_detalle` → bloqueante. Una migración sobre un dataset `bronze.*` nunca emite `ALTER` ni `UPDATE`: define una vista
derivada, porque Bronze no se actualiza (R1-01).

## Lo que el contrato declara y el motor no hace cumplir

Se declara como limitación en el capítulo 6 y en [limitaciones.md](limitaciones.md): vigencia (`validFrom`/`validTo`), frecuencia,
productor, consumidor y responsable son informativos; el tipo `business-rule` existe y ninguna condición de conjunto de este
escenario lo usa; las reglas por registro no llevan tipo; los resultados `technical-error` y `pending` están en el vocabulario y
el motor no los genera en ninguna validación (un error técnico detiene la ejecución). Los contratos 2.0 se aplican a toda la
ejecución de la variante: no se modela la convivencia de versiones ni la migración de consumidores.
