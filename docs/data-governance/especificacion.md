# Especificación · Data Governance — Gobernanza de datos

| Campo | Valor |
|---|---|
| Identificador | `data-governance` (hoy `planned` en `src/platform/catalog.ts`) |
| Título | Gobernanza de datos |
| Término técnico | Data Governance |
| Responsable | Opus (dirección técnica); coplanificación Sonnet |
| Revisores independientes | R1 Gobernanza y gestión de datos · R2 Privacidad, seguridad y motor de políticas · R3 Frontend, pedagogía, accesibilidad y rendimiento · R4 QA adversarial |
| Estado | **normativa para B0** (Incremento A, tras la coplanificación) |
| Fecha | 2026-12-10 |
| Base | `b66b6c0` |

La estructura sigue `docs/plantilla-especificacion-simulador.md` y `docs/simulation-development-standard.md`. Como en Data Lineage y WLL, el documento vive en `docs/data-governance/`.

**La matriz normativa (§4.3) y los invariantes (§8) se fijan antes de implementar.** El motor y el oráculo deben reproducirlos. Si la matriz, el motor y el oráculo discrepan, Opus decide y escribe la resolución en el Apéndice A antes de cambiar código.

## 0. Tesis del simulador

La gobernanza **no es una lista de reglas: es una cadena verificable** (responsabilidad → política → decisión → obligación aplicada → evidencia).

El simulador ejecuta cada solicitud de datos con un motor de políticas determinista:
1. Quién pide, qué, con qué finalidad y en qué contexto.
2. Qué políticas aplican y en qué versión.
3. Qué decide el motor: permitir, denegar o permitir con obligaciones.
4. Qué obligaciones se aplican **antes** de entregar.
5. Qué evidencia queda.

Todo lo que muestra la interfaz se deriva de esa ejecución.

| Par que se distingue | Cómo se ve en el simulador |
|---|---|
| Gobernanza frente a gestión | La política (qué, por qué, quién decide) frente al motor y la plataforma (cómo se ejecuta) |
| Responsabilidad frente a ejecución técnica | RACI: quien aprueba (Owner) no es quien custodia (Custodian) ni quien usa |
| Seguridad frente a privacidad | Un acceso autenticado y autorizado puede violar la finalidad |
| Autorización frente a finalidad | El mismo rol recibe decisiones distintas según el propósito |
| Política declarada frente a control aplicado | Un punto de aplicación (PEP) desconectado deja la política sin efecto (incidente) |
| Incumplimiento, incidente y excepción autorizada | La excepción tiene alcance, vigencia y aprobador; el incumplimiento no |
| Calidad técnica frente a adecuación al propósito | El mismo dato sirve para un tablero y no para decidir sobre un titular |

**El simulador no es una plataforma de cumplimiento.** No certifica, no afirma conformidad legal y no ofrece seguridad real. Es una aplicación estática con datos sintéticos que viajan en el paquete.

## 1. Objetivo pedagógico

El estudiante debe poder **explicar y predecir** la decisión ante una solicitud de datos. La justifica con la política, la responsabilidad, la finalidad y la evidencia. Además reconoce cuándo un control declarado no protege: exposición indirecta, reconstrucción por agregados, seudónimos reversibles o metadatos reveladores.

| Cap. | Título | Objetivo observable | Evidencia en la interfaz |
|---|---|---|---|
| 1 | Fundamentos de gobernanza | Separar decisión (gobernanza) de ejecución (gestión) | Cadena completa de M01 y M02 |
| 2 | Roles y matriz RACI | Asignar R/A/C/I y detectar una violación de separación de funciones | RACI; M08, M09 y M27 |
| 3 | Catálogo y metadatos | Distinguir metadatos técnicos, de negocio y operativos, y lo que revelan | Ficha; M22, M22b y M23 |
| 4 | Clasificación de información | Clasificar y predecir el efecto de una reclasificación | Retícula; incidente 4 |
| 5 | Políticas y estándares | Leer una política versionada y su precedencia | Motor paso a paso; M03, M04 y M21 |
| 6 | RBAC y ABAC | Predecir cuándo un atributo cambia la decisión de un mismo rol | Matriz de permisos; M21 y P-AUD |
| 7 | Privacidad y finalidad | Ver que una autorización sin finalidad compatible se deniega | M01 frente a M02 y M03; incidente 3 |
| 8 | Minimización | Reducir una solicitud a lo necesario | M24 (proyección exigida) |
| 9 | Enmascaramiento, anonimización y seudonimización | Comparar el dato original con el protegido y entender sus límites | Comparador; M05, M19 y M25 |
| 10 | Ciclo de vida y retención | Resolver el choque entre supresión y conservación justificada | M14; incidentes 7 y 8 |
| 11 | Contratos y responsabilidades | Detectar la violación de un contrato de datos | Contrato frente a entrega |
| 12 | Calidad como control | Distinguir calidad técnica de adecuación | Puerta de calidad (M28); M12 |
| 13 | Linaje y auditoría | Reconstruir quién accedió a qué, con qué versión y por qué | Registro encadenado; conciliación; incidente 10 |
| 14 | Incidentes y excepciones | Diferenciar incidente, incumplimiento y excepción | M13 y M12b; incidentes 5 y 6 |
| 15 | Indicadores y madurez | Interpretar indicadores derivados y sus límites | Panel; incidente 1 (M26) |
| 16 | Laboratorio experimental | Formular una hipótesis, ejecutar y contrastar con el oráculo | Laboratorio de decisiones |

## 2. Prerrequisitos y glosario

- **Prerrequisitos:** Data Quality (adecuación), Medallion (Bronze, Silver y Gold), WLL (roles, máscaras, umbral) y Data Lineage (procedencia, impacto).
- **Glosario:** los términos nuevos van en `src/shared/glossary/dg/` (A.9). Los existentes se reutilizan; basta añadir `data-governance` a sus módulos.
- **Marcos de referencia:** DAMA-DMBOK, ISO/IEC 38505 y los modelos de madurez se citan **solo como conceptos**. No se reproduce su contenido ni se afirma alineación formal.
- **Ley Estatutaria 1581 de 2012:** se cita solo lo verificado en la fuente oficial (§21). **Las políticas de la empresa son ficticias** y se rotulan como tales.

## 3. Guion (diez escenarios)

| Escenario | Qué ocurre | Casos |
|---|---|---|
| 1 | Ventas agregadas permitidas | M01, M02 |
| 2 | Correos innecesarios para la finalidad: denegados | M03, M04 |
| 3 | Auditor con registros enmascarados | M05, M06, M22, M22b, M23 |
| 4 | Acceso temporal con aprobación | M07, M08, M09, M27 |
| 5 | Vencimiento o revocación | M10, M11 |
| 6 | La política bloquea publicar datos restringidos en Gold | M12, M12b, M21, M28 |
| 7 | Excepción con alcance y vigencia | M13 |
| 8 | Una conservación justificada frena una supresión | M14 |
| 9 | Cambio de política e impacto en los consumidores | M15 |
| 10 | Acceso indirecto | M16–M20, M25 |

## 4. Escenario canónico

### 4.1 Datos sintéticos (fijos)

**Convenciones**
- **Reloj:** discreto; `t` es entero y **1 tick = 1 día**.
- **Importes:** enteros en pesos, operados con `shared/numeric`.
- **Volúmenes mayores:** solo en el laboratorio, con `shared/random` y semilla.

**Titulares (`crm.clientes`)**

| cliente | nombre | documento | correo | ciudad | rango_edad | segmento | consentimiento_marketing |
|---|---|---|---|---|---|---|---|
| C01 | Cliente 01 | 900100001 | c01@correo.test | Bogotá | 25-34 | empresa | sí |
| C02 | Cliente 02 | 900100002 | c02@correo.test | Medellín | 35-44 | pyme | no |
| C03 | Cliente 03 | 900100003 | c03@correo.test | Bogotá | 25-34 | pyme | sí |
| C04 | Cliente 04 | 900100004 | c04@correo.test | Bogotá | 45-54 | empresa | no |
| C05 | Cliente 05 | 900100005 | c05@correo.test | Medellín | 25-34 | persona | sí |
| C06 | Cliente 06 | 900100006 | c06@correo.test | Bogotá | 35-44 | persona | no |
| C07 | Cliente 07 | 900100007 | c07@correo.test | Cali | 55-64 | empresa | sí |
| C08 | Cliente 08 | 900100008 | c08@correo.test | Medellín | 45-54 | pyme | sí |

**Ventas (`ventas.transacciones`)**

| txn | cliente | fecha | importe | canal |
|---|---|---|---|---|
| T01 | C01 | 2026-11-03 | 250 000 | web |
| T02 | C02 | 2026-11-04 | 180 000 | tienda |
| T03 | C03 | 2026-11-05 | 320 000 | web |
| T04 | C04 | 2026-11-06 | 410 000 | tienda |
| T05 | C05 | 2026-11-07 | 95 000 | app |
| T06 | C06 | 2026-11-08 | 140 000 | web |
| T07 | C07 | 2026-11-09 | 300 000 | tienda |
| T08 | C08 | 2026-11-10 | 210 000 | app |
| T09 | C01 | 2026-11-12 | 175 000 | tienda |
| T10 | C03 | 2026-11-14 | 230 000 | app |
| T11 | C07 | 2026-11-16 | 150 000 | web |
| T12 | C07 | 2026-11-18 | 150 000 | app |

**Totales por ciudad.** Los calcula el motor; esta tabla solo sirve de control.

| Ciudad | Titulares | Ventas | Total |
|---|---|---|---|
| Bogotá | 4 | 6 | 1 525 000 |
| Medellín | 3 | 3 | 485 000 |
| Cali | 1 | 3 | 600 000 |
| Total | 8 | 12 | 2 610 000 |

Cali tiene 3 ventas de un solo titular. Un umbral que contara filas la entregaría; el umbral por titulares la suprime (I14).

**Activos.** Owner U-OWN, Steward U-STW y Custodian U-CUS en todos.
- **Fuentes:** `crm.clientes` y `ventas.transacciones`.
- **Bronze y Silver:** `bronze.clientes`, `bronze.ventas`, `silver.clientes` y `silver.ventas`, con las mismas columnas que las fuentes.
- **Gold:** `gold.ventas_ciudad` (`ciudad`, `n_clientes`, `n_ventas`, `total`) y `gold.segmentos_modelo` (`cliente_seudonimo`, `segmento`, `puntaje`).
- **Cada activo declara:** clasificación máxima, finalidades admitidas, retención y `calidad` (`aprobada` | `rechazada`).

**Clasificación.** Retícula `publico < interno < confidencial < restringido`.

| Columna | Clasificación | Etiquetas | Finalidades admitidas (D-FINALIDAD) |
|---|---|---|---|
| cliente | interno | identificador interno | — |
| nombre | confidencial | identificador-directo, dato-personal | auditoria-cumplimiento, atencion-titular |
| documento | restringido | identificador-directo, dato-personal | auditoria-cumplimiento, atencion-titular |
| correo | confidencial | identificador-directo, dato-personal | marketing-directo, auditoria-cumplimiento, atencion-titular |
| consentimiento_marketing | confidencial | metadato-de-autorizacion | marketing-directo, auditoria-cumplimiento, atencion-titular |
| ciudad, rango_edad | interno | cuasi-identificador, dato-personal | analisis-comercial, modelado-analitico, marketing-directo, auditoria-cumplimiento, atencion-titular |
| segmento, txn, fecha, importe, canal | interno | — | — |

**Sujetos.** Atributos ABAC: `area`, `formacion_privacidad`, `vinculo`. `Subject.roles` es un conjunto.

| Sujeto | Rol | Atributos |
|---|---|---|
| U-OWN | Data Owner comercial | — |
| U-STW | Data Steward | — |
| U-CUS | Data Custodian | — |
| U-ENG | Data Engineer | — |
| U-SCI | Data Scientist | — |
| U-ANA | Analista comercial | `area=comercial`, `formacion=sí`, `vinculo=planta` |
| U-ANX | Analista | **sin `area`** |
| U-AUD | Auditor interno | `formacion=sí` |
| U-MKT | Analista de marketing | `formacion=no` |

**Finalidades:** `analisis-comercial`, `auditoria-cumplimiento`, `operacion-plataforma`, `marketing-directo`, `modelado-analitico` y `atencion-titular`.

**Operaciones:** `read`, `read-aggregate`, `export`, `publish`, `delete`, `grant-approve` (también aprueba excepciones) y `catalog-view`. Los usos `filter`, `join`, `sort` y `groupBy` se derivan de la forma de la consulta.

### 4.2 Política canónica `v1` (desde `t = 0`; ficticia)

| Regla | Efecto | Objetivo | Condición | Obligaciones | Exceptuable |
|---|---|---|---|---|---|
| P-CAT-GOLD | permitir | cualquier rol · `catalog-view` · `gold.*` | — | — | — |
| P-CAT-REST | permitir | cualquier rol · `catalog-view` · `crm.*`, `ventas.*`, `bronze.*`, `silver.*` | — | `redact-metadata` | — |
| P-ANA-AGG | permitir | analista · `read-aggregate` · `gold.ventas_ciudad` · `analisis-comercial` | `area = comercial` | `suppress-small-groups(3)` | — |
| P-ANA-AGG-SILVER | permitir | analista · `read-aggregate` · `silver.ventas(*)` ⋈ `silver.clientes(cliente,ciudad,segmento)` · `analisis-comercial` | `area = comercial` | `suppress-small-groups(3)` | — |
| P-ANA-VENTAS | permitir | analista · `read` · `silver.ventas` · `analisis-comercial` | `area = comercial` | `project-only(txn,fecha,importe,canal)` | — |
| P-EXPORT-AGG | permitir | analista · `export` · `gold.ventas_ciudad` · `analisis-comercial` | `area = comercial` | `suppress-small-groups(3)`, `watermark` | — |
| P-AUD | permitir | auditor · `read` · `silver.clientes` · `auditoria-cumplimiento` | `formacion = sí` | `mask(documento, ultimos-4)`, `mask(correo, dominio)`, `no-export` | — |
| P-ENG-TEMP | permitir | ingeniero · `read` · `bronze.*`, `silver.*` · `operacion-plataforma` | autorización vigente | `mask(nombre, total)`, `mask(documento, total)`, `mask(correo, total)` | — |
| P-CUS | permitir | custodian · `read` · `crm.*`, `bronze.*`, `silver.*` · `operacion-plataforma` | — | `mask(nombre, total)`, `mask(documento, total)`, `mask(correo, total)` | — |
| P-SCI | permitir | científico · `read` · `silver.clientes` · `modelado-analitico` | — | `project-only(cliente,ciudad,rango_edad,segmento)`, `pseudonymize(cliente, con-clave)` | — |
| P-MKT | permitir | marketing · `read` · `silver.clientes(cliente,correo)` · `marketing-directo` | — | `row-filter(consentimiento_marketing = sí)` | — |
| P-OWNER-APPROVE | permitir | Owner del activo · `grant-approve` | — | — | — |
| P-SUPRESION | permitir | steward · `delete` · `crm.*`, `ventas.*`, `bronze.*`, `silver.*` · `atencion-titular` | — | — | — |
| P-PUBLISH-GOLD | permitir | ingeniero · `publish` → `gold.*` · `operacion-plataforma` | `calidad` del origen `= aprobada` | — | — |
| D-FINALIDAD | denegar | **exposición efectiva** de una columna `≥ confidencial` con una finalidad que la columna no admite | — | — | **sí** |
| D-GOLD-RESTRINGIDO | denegar (estructural) | `publish` → `gold.*` de columnas `≥ confidencial` o `identificador-directo` | — | — | no |
| D-USO-INDIRECTO | denegar (estructural) | uso (`filter`, `join`, `sort`, `groupBy`) de una columna fuera del alcance del permiso o la excepción que cubre la solicitud | — | — | no |
| D-SOD | denegar (estructural) | `grant-approve` en que el aprobador es el solicitante | — | — | no |
| D-HOLD | denegar (estructural) | `delete` sobre unidades bajo conservación justificada; la supresión **se difiere** | — | — | no |
| RET-CLIENTES | retención | `crm.clientes`, `bronze.clientes`, `silver.clientes` | 1 825 ticks tras la baja | — | — |
| H-01 | conservación justificada | todas las copias de las ventas de C05 (`ventas.transacciones`, `bronze.ventas`, `silver.ventas`) | desde `t = 18` hasta que se levante | — | no |

**Versión `v2`** (desde `t = 25`; escenario 9):
- P-ANA-AGG y P-ANA-AGG-SILVER pasan a `k = 5`.
- Se activa la diferenciación (§5.4).
- P-MKT exige además `formacion = sí`.

### 4.3 Matriz normativa

**Convenciones**
- **Ejecución:** cada fila corre en **su propia configuración**: la base, v2 si se indica, y los eventos que nombra. No es una única ejecución continua; el guion del capítulo 1 es otra ejecución.
- **Resultados:** `PERMIT`, `DENY` o `PERMIT+O`.
- **Razones:** la columna «Razones» es un **subconjunto exigido** del conjunto real. «principal» marca la primera.
- **Evidencia:** toda fila deja evidencia (I6).
- **Código:** la matriz es un dato en `domain/data/matrix.ts`. La prueba `dg-bint-matrix` compara matriz, motor y oráculo.

| Id | Solicitud (sujeto · operación · recurso · finalidad · t) | Esperado | Razones (⊆) / efectos exigidos |
|---|---|---|---|
| M01 | U-ANA · read-aggregate · gold.ventas_ciudad · analisis-comercial · 1 | PERMIT+O | `rule-permit(P-ANA-AGG)`; se suprime 1 grupo, sin nombrarlo; Bogotá 4/6/1 525 000; Medellín 3/3/485 000 |
| M02 | ídem · marketing-directo | DENY | `default-deny` |
| M03 | U-ANA · read · silver.clientes(cliente,correo) · analisis-comercial · 1 | DENY | principal `rule-deny(D-FINALIDAD, correo)`; `default-deny` |
| M04 | U-ANA · read · silver.clientes(cliente,ciudad,segmento) · analisis-comercial · 1 | DENY | `default-deny` |
| M05 | U-AUD · read · silver.clientes(cliente,documento,correo,ciudad) · auditoria-cumplimiento · 2 | PERMIT+O | `rule-permit(P-AUD)`; 16 celdas transformadas: 8 de `documento` → `*****0001`… y 8 de `correo` → `***@correo.test`; `cliente` y `ciudad` en claro |
| M06 | U-AUD · export (`derivedFrom` M05) · 2 | DENY | `obligation-incompatible(no-export)`; `default-deny` |
| M07 | U-ENG · read · bronze.clientes(*) · operacion-plataforma · 1 | DENY | `missing-grant` |
| M08 | U-ENG solicita G1 y la aprueba él mismo · 2 | DENY | `sod-violation`; `unauthorized-approver` |
| M09 | En t=2, U-OWN aprueba G1 = U-ENG · read · `bronze.*`, `silver.*` · operacion-plataforma · `[2, 9)`. Lectura de bronze.clientes(*) en t=3 | PERMIT+O | `rule-permit(P-ENG-TEMP)` con G1; máscara total en `nombre`, `documento` y `correo` |
| M10 | G1 como en M09; lectura en t=9 | DENY | `grant-expired` |
| M11 | G1 como en M09, revocada en t=5; lecturas en t=4 y t=5 | PERMIT+O; DENY | `grant-revoked` en t=5 |
| M12 | U-ENG · publish silver.clientes(correo) → gold.segmentos_modelo · operacion-plataforma · 6 | DENY | `structural-deny(D-GOLD-RESTRINGIDO)` |
| M12b | Crear una excepción que anule D-GOLD-RESTRINGIDO | rechazada | `exception-rejected` (I13) |
| M13 | EX-01: U-ANA · read · silver.clientes(cliente,ciudad,segmento) · analisis-comercial · `[10, 15)`; aprueba U-OWN; sin `overrides`; obligaciones `project-only(cliente,ciudad,segmento)` y `pseudonymize(cliente, con-clave)`. Lecturas en t=12, en t=15 y en t=12 añadiendo `correo` | PERMIT+O; DENY; DENY | `exception-permit(EX-01)`; luego `default-deny` y `exception-expired`; con `correo`, principal D-FINALIDAD y `out-of-scope(EX-01)`. El hash de v1 es idéntico antes, durante y después (I5) |
| M14 | U-STW · delete C05 · atencion-titular · 20, con H-01 activa; H-01 se levanta en t=30 | PERMIT+O (parcial) | Se suprimen `nombre`, `documento` y `correo` de C05 en todas las copias. Las ventas de C05 quedan en `deletion-deferred(legal-hold, H-01)` y el resto de C05 se conserva **en cuarentena**. En t=30 se ejecuta lo diferido con un registro `lifecycle` |
| M15 | v2 en t=25; impacto en t=25 sobre los consumidores registrados | informe | El tablero (consulta de M01) pasa de 1 a 3 grupos suprimidos. La campaña (U-MKT, consulta de P-MKT) pasa de PERMIT+O a DENY (`condition-false`, `default-deny`). El modelo (U-SCI, consulta de P-SCI) no cambia. Ninguna decisión pasada cambia (I18) |
| M16 | U-ANA · read-aggregate silver.ventas ⋈ silver.clientes por `cliente`, filtrado por `documento = <literal>` · analisis-comercial · 1 | DENY | `indirect-use(filter, documento)` |
| M17a | Igual, uniendo con `silver.clientes.documento` como clave y sin filtro | DENY | `indirect-use(join, documento)` |
| M17b | Unión por `cliente`, agrupado por `ciudad`, `sum(importe)` | PERMIT+O | `rule-permit(P-ANA-AGG-SILVER)`; mismas cifras que M01 |
| M18 | U-ANA con EX-01 · t=12 · read silver.clientes(cliente,ciudad,segmento) ordenado por `correo` | DENY | `indirect-use(sort, correo)` |
| M19 | Par sobre silver.ventas ⋈ silver.clientes: A = `sum(importe)` de todos y B = ídem con `ciudad ≠ Cali`. Se evalúa en v1 (t=1) y en v2 (t=26) | v1: PERMIT+O y PERMIT+O. v2: PERMIT+O y DENY | En v1, A − B = 600 000, el importe de C07: reconstrucción. En v2, B da `differencing-blocked` |
| M19c | Par Bogotá y Bogotá sin `segmento = persona`, en v1 y en v2 | v1: ambos PERMIT+O. v2: ambos PERMIT+O con el grupo suprimido | En v1 la diferencia es 140 000, el importe de C06. En v2 protege por supresión total, que destruye la utilidad |
| M20 | Traza o `explain` de M05; exportación `derivedFrom` M01 | Sin originales; PERMIT+O | Ninguna salida contiene los patrones de A.7; `watermark` presente |
| M21 | U-ANX · consulta de M01 · 1 | DENY | principal `indeterminate(area)` |
| M22 | U-ANA · catalog-view · silver.clientes · 1 | PERMIT+O | `redact-metadata`: estadísticas ocultas en 8 de 8 columnas; nombre, tipo y clasificación visibles |
| M22b | U-SCI · ídem | PERMIT+O | Estadísticas ocultas en 5 de 8; visibles `ciudad`, `rango_edad` y `segmento` |
| M23 | U-ANA · catalog-view · gold.ventas_ciudad · 1 | PERMIT | Sin obligaciones |
| M24 | U-SCI · read · silver.clientes(*) · modelado-analitico · 1 | PERMIT+O | `columnsDropped` = `nombre`, `documento`, `correo`, `consentimiento_marketing`; `cliente` seudonimizado |
| M25 | U-AUD · read silver.clientes(cliente,correo) ordenado por `correo` · auditoria-cumplimiento · 2 | PERMIT+O | El orden se calcula sobre el valor **protegido**: todos empatan y se desempata por `cliente`, sin revelar el orden real |
| M26 | Incidente 1: U-ANA con el rol `custodian` · read silver.clientes(cliente,ciudad,segmento) · operacion-plataforma · 1, frente a la misma solicitud sin ese rol | PERMIT+O frente a DENY | `rule-permit(P-CUS)` |
| M27 | U-STW aprueba G1 sin ser el Owner · 2 | DENY | `unauthorized-approver` |
| M28 | U-ENG · publish silver.ventas → gold.ventas_ciudad · operacion-plataforma · 6, con `calidad = rechazada` y con `calidad = aprobada` | DENY; PERMIT | `condition-false`, `default-deny` |

### 4.4 Incidentes (10, con efecto real en el motor)

| # | Incidente | Activación | Efecto observable | Recuperación |
|---|---|---|---|---|
| 1 | Permisos excesivos | U-ANA recibe el rol `custodian` | M26 pasa de DENY a PERMIT+O; el índice de mínimo privilegio puede subir porque el privilegio se ejerce (A.18) | Retirar el rol; la revisión de accesos lo señala |
| 2 | Acceso sin autorización | El PEP del tablero no consulta al PDP | Hay entregas sin decisión; la conciliación las detecta | Reconectar el PEP |
| 3 | Cambio de finalidad | U-MKT usa en una campaña datos obtenidos para `analisis-comercial` | El uso registrado no coincide con la finalidad de la decisión | Denegar y registrar la desviación |
| 4 | Clasificación incorrecta | `correo` se reclasifica como `interno` | D-FINALIDAD deja de aplicar y la razón principal de M03 pasa a `default-deny`. Con una excepción que cubra `correo`, M03 pasa a PERMIT+O | Reclasificar y analizar el impacto |
| 5 | Revocación no aplicada | El PEP guarda decisiones en caché con TTL = 3 | Tras revocar G1 en `r`, el PEP sigue entregando en `[r, tCaché + 3)` | Invalidar la caché |
| 6 | Excepción vencida | Un PEP con una copia local desactualizada usa EX-01 en t=16 | El PDP deniega pero el PEP entrega; la conciliación lo detecta | Retirar la copia vencida |
| 7 | Retención excedida | El ciclo de vida no se ejecuta (variante: baja de C08 en `t = −1 820`, que vence en 5) | Quedan datos fuera de retención | Ejecutar el ciclo de vida |
| 8 | Eliminación indebida | Se suprimen las ventas de C05 ignorando H-01 | El detector de I9 informa `suprimido ∧ conservado` | Restaurar desde la copia de conservación |
| 9 | Exposición indirecta | Se desactiva D-USO-INDIRECTO | M16, M17a y M18 dejan de denegarse por uso indirecto | Reactivar la regla |
| 10 | Falta evidencia de auditoría | El registro de un PEP falla en silencio | Huecos en `pepSeq` y accesos sin registro | Reprocesar y marcar el hueco |

Cada incidente tiene afirmaciones de evidencia para la activación y para la recuperación. `incidentes.md` se genera desde el código.

## 5. Dominio

### 5.1 Capas

| Capa | Ubicación | Contenido |
|---|---|---|
| Contratos | `domain/contract.ts`, `types.ts`, `ids.ts`, `limits.ts`, `util/` | Tipos, vocabulario, límites y utilidades |
| Datos | `domain/data/` | Escenario, políticas y matriz, como datos |
| PDP | `domain/policy/` | Objetivo, condición, combinación, razones, estado de las autorizaciones y alcance de las excepciones |
| PEP | `domain/enforce/` | Aplicación de obligaciones, redacción y metadatos |
| Consultas | `domain/query/` | Forma de la consulta, usos, uso indirecto, poblaciones y diferenciación |
| Ciclo de vida | `domain/grants.ts`, `exceptions.ts`, `lifecycle.ts`, `dataContract.ts`, `qualityGate.ts` | Autorizaciones, excepciones, retención, contratos y puerta de calidad |
| Ejecución | `domain/audit.ts`, `impact.ts`, `incidents.ts`, `metrics.ts`, `steps.ts`, `replay.ts`, `runScenario.ts`, `lab.ts` | Auditoría, impacto, incidentes, métricas, reproducción y laboratorio |
| Oráculo | `domain/reference.ts` | **Independiente**: solo importa tipos |
| Interfaz | `state/`, `content/`, `components/`, `links.ts` | Estado, contenido, componentes y enlaces |

Se reutilizan de `shared/`: `random`, `numeric`, `links`, `modes`, `playback`, `simulation-shell`, `evaluation` y `glossary`. **No se importa nada de otros simuladores.**

### 5.2 Decisión (semántica normativa)

**Valor de cada regla (lógica de tres valores).** Cada regla toma uno de estos valores:
- `aplica`
- `no-aplica`: el objetivo no coincide.
- `condicion-falsa`
- `indeterminada`: **falta** un atributo que la condición necesita.

Un atributo con valor `false` da `condicion-falsa`, no `indeterminada`. Un atributo que no está en el vocabulario es un error de validación al cargar la política.

**Excepción.** Es un **permiso con alcance**: `{sujetos, operaciones, recurso, columnas, finalidades, [desde, hasta), aprobador, overrides, obligaciones}`.
- *Cubre* una solicitud si todas sus dimensiones están dentro del alcance y `t ∈ [desde, hasta)`.
- Si la cubre, actúa como permiso y cancela **solo** las denegaciones exceptuables que enumera en `overrides`.
- Sin `overrides`, solo suple la ausencia de permiso.

**Combinación.** Es una fórmula única; motor y oráculo la implementan con algoritmos distintos. Variables:
- `S`: alguna regla estructural aplica o está indeterminada.
- `D`: alguna denegación no estructural aplica o está indeterminada, y no la cancela una excepción que cubre la solicitud.
- `P`: algún permiso aplica.
- `E`: alguna excepción cubre la solicitud.

**`permit ⇔ ¬S ∧ ¬D ∧ (P ∨ E)`**; en cualquier otro caso, `DENY`.

**Razones**
- Forman un conjunto ordenado por nivel: estructural, denegación, autorización o excepción, permiso y defecto. Dentro de cada nivel, por orden de las reglas.
- La primera es la **principal**.
- Si no hay permisos aplicables pero alguno es `indeterminado`, la razón principal es `indeterminate(attr)`, no `default-deny`.

**PERMIT+O frente a PERMIT.** Depende solo de la lista de obligaciones: `PERMIT+O` si no está vacía, `PERMIT` si lo está. No depende de si las obligaciones llegan a transformar el dato. Una unidad de supresión diferida cuenta como obligación pendiente (`units` con `deferred`), así que una supresión parcial es `PERMIT+O` (A.13).

**Columnas de la solicitud**
- Columnas explícitas fuera del alcance o de la proyección: `DENY (out-of-scope)`. No hay concesión parcial de columnas.
- Comodín `*`: se entregan las columnas efectivas permitidas, con `columnsDropped`.

**D-FINALIDAD.** Se evalúa sobre la **vista efectiva**, ya con obligaciones. No se consideran expuestas las columnas con `mask(total)`, con seudónimo con clave ni las eliminadas por proyección. Los usos solo los juzga D-USO-INDIRECTO.

**Dos fases**
1. `decide(req, ctx)`: pura y sin datos.
2. `enforce(decision, shape, data, ctx)`: puede **degradar** a `DENY` por `differencing-blocked` o por `obligation-unfulfillable`.

`execute` compone ambas fases y es lo **único que escribe** en la auditoría, siempre con el resultado final.

### 5.3 Obligaciones (aplicadas antes de entregar)

| Obligación | Efecto | Si es incumplible |
|---|---|---|
| `project-only(cols)` | Proyección (minimización) | `DENY` si la intersección de proyecciones deja fuera una columna explícita |
| `mask(col, método)` | Método `ultimos-4`, `dominio` o `total` | `DENY` si el método no corresponde al tipo |
| `pseudonymize(col, con-clave \| sin-clave)` | Con clave: `hash53(clave, finalidad, valor)`, didáctico. Sin clave: hash reversible por diccionario (limitación enseñada) | `DENY` |
| `generalize(col, nivel)` | Ciudad → región; edad → rango más ancho | `DENY` |
| `suppress-small-groups(k)` | Suprime los grupos con menos de k **titulares distintos** | `DENY` si se aplica a un `read` por filas |
| `row-filter(pred)` | Filtra filas. Es un uso interno de la obligación, no un uso indirecto; solo se aprende el número de filas | — |
| `no-export` | La `export` derivada (`derivedFrom`) se deniega con `obligation-incompatible` | — |
| `watermark` | Marca la exportación con el identificador de la decisión | `DENY` |
| `redact-metadata` | Oculta las estadísticas (distintos, mínimo, máximo, ejemplos) de las columnas que el sujeto no recibe **en claro** por ningún permiso | — |

**Orden fijo de aplicación**
1. `row-filter`
2. `project-only`
3. `generalize`
4. `mask` y `pseudonymize`
5. agregación
6. `suppress-small-groups`
7. `watermark`

**Conflictos entre obligaciones**
- Por columna gana la más fuerte: eliminada > `mask(total)` > seudónimo con clave > seudónimo sin clave > máscara parcial > `generalize` > en claro. La más débil queda registrada como `subsumida`.
- Entre umbrales gana el k mayor.
- Los `row-filter` se combinan con AND y las proyecciones se intersectan.
- Una obligación desconocida se rechaza al validar; si aun así llega a ejecutarse, se deniega (I3).
- Las obligaciones de varios permisos se acumulan.
- Una excepción no relaja las obligaciones de un permiso que también aplica. El solapamiento genera un aviso de revisión.

**Usos sobre valores protegidos.** `filter`, `sort`, `groupBy` y `join` sobre una columna con obligación se evalúan sobre el valor **ya protegido**. Esto corrige el defecto de WLL (ordenar por una columna enmascarada revelaba el orden).

### 5.4 Uso indirecto, diferenciación y metadatos

**Uso indirecto**
- Toda columna usada (`usesOf(shape)`, única fuente de los usos) debe estar en el alcance de columnas del permiso o la excepción que cubre la solicitud. Si no lo está, se aplica D-USO-INDIRECTO.
- La traza, el `explain` y los mensajes pasan por `redact.ts`, el **único punto de salida**.
- La auditoría guarda la forma de la consulta con los literales sustituidos por su clase (`literal:str`). No guarda ni el valor ni su hash.

**Diferenciación (v2).** Es un control con estado del PEP.
- **Población:** titulares que contribuyen a alguna celda entregada.
- **Regla:** se deniega una respuesta con población `P'` si, para una población `Q` ya respondida al mismo sujeto y finalidad, se cumple (`P' ⊂ Q` o `Q ⊂ P'`) y `1 ≤ |P' △ Q| ≤ k − 1`.
- **Ventana:** `DIFF_WINDOW = 30` ticks, con un máximo de `DIFF_HISTORY = 64` respuestas, recorridas en orden `(t, seq)`.
- **Historial:** solo contiene respuestas entregadas con el control activo. Cuando una versión de política lo activa, el historial empieza vacío. Así, las respuestas de v1 no bloquean las de v2 (A.13).
- **Trazabilidad:** el historial forma parte del contexto (`contextDigest` en la auditoría), por lo que I7 se mantiene.
- **Limitación declarada:** no detecta cadenas de más de dos consultas ni colusión entre sujetos.

### 5.5 Modelo temporal

**Autorizaciones**
- Existen solo desde su aprobación; no se admite `desde < tick de aprobación`.
- Estado en `t`, evaluado en este orden: `revoked` si `r ≤ t` y `r < hasta`; si no, `expired` si `t ≥ hasta`; si no, `not-yet-valid` si `t < desde`; si no, `active`.

**Orden de los eventos.** Los eventos de un mismo tick se procesan por `seq`, y una decisión ve los anteriores de su tick.

**PDP y PEP.** El PDP es consistente al instante. Solo un PEP con caché o con una copia local de excepciones se retrasa (incidentes 5 y 6).

**Versiones de política**
- Una decisión en `t` usa la última versión con `vigenteDesde ≤ t`.
- **Una decisión pasada nunca se reevalúa.** El impacto (M15) es una simulación aparte.
- Una excepción creada con v1 sigue viva con v2, pero se marca «por revisar». M15 la señala si v2 cambia una regla que esa excepción cancela.

### 5.6 Ciclo de vida

**Estados:** `activo → baja → retenido → suprimido`, más `conservado` mientras haya una conservación justificada.

**Supresión por unidades.** Un `delete` se descompone en unidades (activo × filas × columnas).
- Cada unidad se ejecuta o se difiere con la razón `legal-hold`.
- El resultado es `PERMIT+O` (parcial) si al menos una unidad se ejecuta.
- Lo diferido se ejecuta cuando se levanta la conservación y deja un registro `lifecycle`.
- **El plan cubre todas las copias:** `crm.*`, `ventas.*`, `bronze.*` y `silver.*`.

**Cuarentena** (decidida en A.3). Un titular con una supresión pendiente queda excluido de las lecturas de `analisis-comercial`, `modelado-analitico` y `marketing-directo`. Sus datos conservados siguen siendo personales; es un residuo que se declara.

**Retención.** Al vencer el plazo, el ciclo de vida programa la supresión.

## 6. Contratos (B0)

**Vocabulario cerrado (`domain/contract.ts`)**
- Clasificaciones y etiquetas; roles, finalidades, operaciones y usos.
- Efectos y tipos de obligación, con la forma de sus parámetros. **La escala de fuerza y el orden de etapas no viven aquí sino en `enforce/`,** para que el oráculo no los comparta.
- Estados de autorización y de ciclo de vida.
- Razones: `rule-permit`, `exception-permit`, `rule-deny`, `default-deny`, `indeterminate`, `condition-false`, `missing-grant`, `grant-expired`, `grant-revoked`, `grant-not-yet-valid`, `sod-violation`, `unauthorized-approver`, `out-of-scope`, `exception-expired`, `exception-rejected`, `structural-deny`, `indirect-use`, `differencing-blocked`, `obligation-unfulfillable`, `obligation-incompatible`, `legal-hold` e `invalid-request`.

**Tipos (`domain/types.ts`)**
- `QueryShape`: `source`, `projection`, `predicates` (sus valores solo existen en la ejecución), `join?`, `sort?` y `aggregate?`. Los usos se derivan con `usesOf`.
- `Request`: incluye `derivedFrom?` y `pep`.
- `DecisionContext`: `history`, `disabledRules`, `policyHash` y `contextDigest`.
- `Decision`: `outcome`, `reasons`, `considered`, `obligations`, `grantId?`, `exceptionId?`, `units?` y `phase`.
- `EnforcedResult`: sin valores originales protegidos.
- `AuditRecord`: `seq`, `pepSeq`, `kind`, forma de la consulta sin literales, versión, hash de la política, reglas con su estado, `prevHash` y `hash`.
- Además: `Subject`, `Asset`, `Column`, `PolicySet`, `Rule`, `Obligation`, `Grant`, `Exception`, `LifecycleEvent`, `ImpactReport`, `Incident`, `Metric` y `LabParams`.

**Ganchos de mutación (solo para pruebas)**
- `EngineHooks`: `combine`, `disableDefaultDeny`, `ignoreRevocation` e `indeterminateAsPermit`.
- `EnforceHooks`: `skipObligation`, `sortOriginal` y `leakTrace`.

**Entradas externas.** Las del laboratorio y los enlaces se validan con funciones puras que nunca lanzan: devuelven un error con su motivo. Las cotas están en `limits.ts`.

## 7. Ejecución

`runScenario(config)` es determinista:
1. Construye el estado inicial.
2. Ejecuta en orden `(t, seq)` los eventos: solicitudes, aprobaciones, revocaciones, excepciones, cambios de política y de clasificación, ciclo de vida, incidentes y recuperaciones.
3. Produce una **ejecución congelada** con las decisiones, los resultados entregados, la auditoría, el registro de accesos de los PEP y el estado final.

Las vistas leen esa ejecución y nunca recalculan.

## 8. Invariantes (normativos; cada uno con prueba)

| Id | Invariante | Prueba |
|---|---|---|
| I1 | Sin un permiso aplicable ni una excepción que cubra la solicitud, el resultado es DENY | Matriz y propiedades |
| I2 | Ni una autorización ni una excepción permiten operaciones, columnas, usos o finalidades fuera de su alcance | Propiedades |
| I3 | Las obligaciones se aplican antes de entregar. Ningún valor de una columna protegida o proyectada aparece en el resultado, la traza, los mensajes ni la exportación. Una obligación incumplible da DENY | Propiedades y mutación |
| I4 | Para todo `t ≥ r` (autorización revocada) o `t ≥ hasta` (vencida), el PDP deniega con esa autorización | Propiedades temporales |
| I5 | Una excepción no modifica la política: el hash de la versión es idéntico antes, durante y después | Hash |
| I6 | Cada solicitud decidida genera exactamente un registro `decision`; los eventos de ciclo de vida generan registros `lifecycle` | Conteo |
| I7 | La auditoría conserva la versión, el hash de la política, las reglas, la excepción y el `contextDigest`. Reevaluar con esos datos reproduce la decisión | Reproducción |
| I8 | Los valores restringidos no salen por filtro, unión, orden, agrupación, traza, mensajes, metadatos del catálogo, auditoría ni exportación | Barrido adversarial (A.7) |
| I9 | Con el motor sin incidentes, ningún dato está `suprimido` y `conservado` a la vez, y toda supresión no ejecutada queda `diferida` con su razón. Con el incidente 8, el detector informa la contradicción | Propiedades y detección |
| I10 | El oráculo solo importa tipos y **no importa valores de `contract.ts`**. Coincide con el motor en la matriz y en políticas y solicitudes generadas | Importaciones y prueba diferencial |
| I11 | Con la misma configuración y semilla se obtiene la misma ejecución (mismo hash) | Doble ejecución |
| I12 | Nadie aprueba su propia autorización o excepción; el aprobador es el Owner del activo | Matriz y propiedades |
| I13 | Las prohibiciones estructurales no son exceptuables; crear una excepción sobre ellas falla | M12b |
| I14 | Ningún grupo entregado tiene menos de k titulares distintos | Propiedades y caso Cali |
| I15 | Sin la clave, el seudónimo con clave no se revierte dentro del modelo. El seudónimo sin clave sí se revierte por diccionario, y no se presenta como anonimización | Prueba dirigida |
| I16 | Las métricas y animaciones se derivan de la ejecución y coinciden con lo que se muestra | Vistas |
| I17 | La conciliación detecta todo acceso de un PEP sin decisión o con una decisión que, recalculada, es DENY (incidentes 2, 5, 6 y 10) | Incidentes |
| I18 | Cambiar la versión de la política no altera decisiones pasadas | Reproducción |
| I19 | Los usos de una columna protegida se evalúan sobre el valor protegido: dos originales con las mismas representaciones protegidas dan la misma salida | Propiedad metamórfica |

## 9–17. Diseño visual, explicaciones, métricas, preguntas y accesibilidad

**Vistas (12).** Todas se derivan de la ejecución; el reparto por capítulo está en A.10.
- `raci`
- `catalog`, con la retícula de clasificación como pestaña
- `engine`: fases objetivo → condición → combinación → obligaciones → entrega
- `permissions`: sujeto × recurso × finalidad
- `comparator`
- `lifecycle`
- `grants`
- `audit`: cadena de registros y conciliación
- `impact`
- `contract`
- `indicators`
- `lab`

**Tarjeta de solicitud.** Aparece en toda decisión con: sujeto, recurso, finalidad, contexto, políticas aplicables con su estado de tres valores, decisión, obligaciones y evidencia (identificador de auditoría).

**Lente del comparador.** Las vistas del solicitante están redactadas y entran en el barrido de fugas. `comparator` es la **única** superficie con originales: se rotula «vista del gobierno del dato» y se oculta bajo el candado.

**Presentación y accesibilidad**
- Color con los tokens de estado existentes, siempre con icono y texto además del color.
- Animaciones derivadas de los pasos del motor, con `prefers-reduced-motion`.
- Legible a 1280×720 y 1920×1080.
- Teclado: las matrices se recorren con flechas y el foco es visible.
- axe sin infracciones de WCAG A/AA, ejecutando `settleAnimations` antes de cada `analyze()` (Gate F10, G04).

**Métricas.** Se calculan desde la ejecución:
- activos con Owner;
- columnas clasificadas y columnas personales sin finalidad;
- solicitudes por resultado y denegaciones por razón;
- autorizaciones vigentes, vencidas y revocadas;
- excepciones vigentes, vencidas y por revisar;
- cobertura de auditoría: decisiones con evidencia sobre accesos;
- registros fuera de retención y supresiones diferidas;
- **índice de mínimo privilegio**: triplas (activo, operación, finalidad) usadas en un PERMIT sobre las alcanzables por reglas, autorizaciones y excepciones vigentes.

Sin datos, una métrica vale `null` y lleva su motivo.

**Preguntas**
- De 3 a 5 por capítulo, con `evidence`, `reveals` y `leaks`.
- Los fragmentos de `leaks` son cortos e independientes de la puntuación (lección de q5-2 de Data Lineage).
- Bajo el candado se ocultan el resultado, las obligaciones y las razones de las solicitudes preguntadas. La solicitud, la política y los datos siguen visibles.
- Rótulos neutros (`labelsAreNeutral`): en el capítulo 16, «Caso A», «Caso B»…

**Modos:** `presentation`, `exploration` y `evaluation`. El laboratorio es el capítulo 16, no un modo.

## 18. Rendimiento

**Motor en Node**
- Capacidad oficial: 1 000 titulares, 50 reglas y 5 000 solicitudes por lote en menos de 1 s.
- Capacidad experimental: 10 000 titulares y 20 000 solicitudes. Un estimador avisa por encima de `LAB_WARN_MS` y rechaza por encima de `LAB_REJECT_MS`, calibrado con mediciones.
- Poblaciones como bitsets y uniones por hash.

**Interfaz en producción (Chromium y WebKit)**
- Cambiar de capítulo, paso o modo con una mediana de 100 ms o menos.
- Por encima de un umbral, las tablas se agregan o se paginan.
- **El formulario solo ofrece la capacidad que `bench-dg-ui` haya medido.**

**Benchmarks:** sin aciertos de caché y con semilla nueva en cada repetición (`bench/dg-engine.bench.ts`, `scripts/bench-dg-ui.mjs`).

## 19–20. Pruebas y aceptación

**Pruebas**
- Unitarias por capa.
- Matriz de tres vías: matriz ↔ motor ↔ oráculo.
- Diferencial sobre **políticas y solicitudes generadas**, con vocabulario reducido y enumeración completa, para ejercitar la denegación indeterminada.
- De propiedades: I1–I4, I9, I14 e I19.
- Metamórficas:
  - añadir una denegación nunca convierte DENY en PERMIT;
  - el orden de las reglas no cambia el resultado;
  - renombrar titulares no cambia las cifras.
- **Mutación focalizada:** `skipObligation`, `permit-overrides`, `ignoreRevocation`, `disableDefaultDeny`, `sortOriginal` y `leakTrace`. Cada mutante debe ser detectado por al menos una prueba, y la matriz debe estar entre ellas.
- Barrido de fugas: las del candado y las indirectas.
- E2E `e2e/dg.spec.ts`: axe, maquetación a 720p y 1080p, teclado y enlaces profundos.
- `tests/dg-docs.test.ts`.

**Integración**
- `links.ts` (`DG_MODES`), `state/linkBinding.ts` y `useDeepLink`.
- Listas de las pruebas que hay que actualizar:
  - `tests/platform.test.ts`;
  - `tests/extensibility.test.ts`: la lista y `ROOT['data-governance'] = 'dg'`;
  - `e2e/library.spec.ts`;
  - `tests/links-modules.test.ts`: `CASES`;
  - `GROUPS` en `scripts/regresion.mjs`, con prefijo `dg`.
- `e2e-pages/pages.spec.ts` deja de enumerar ids para el subconjunto de modos; lo deriva del capítulo final de laboratorio publicado en el catálogo (A.8).
- `catalog.json` mantiene `schemaVersion` 1.
- `pages:check` y `e2e:pages` pasan bajo `/Data_Visual_Lab/` con la CSP de producción.

**Aceptación:** los criterios de cierre del brief de la Fase 10.

## 21. Referencias normativas verificadas

**Ley Estatutaria 1581 de 2012.** Fuente: Secretaría General del Senado, http://www.secretariasenado.gov.co/senado/basedoc/ley_1581_2012.html. Consultada el 2026-12-10; la página indica una actualización del 30-11-2026.

**Contenido verificado en esa fuente**
- **Títulos de los artículos 1 a 30.** Entre ellos: 3 «Definiciones», 4 «Principios para el tratamiento de datos personales», 5 «Datos sensibles», 8 «Derechos de los titulares», 9 «Autorización del titular», 10 «Casos en que no es necesaria la autorización», 17 y 18 «Deberes» de responsables y encargados, 19 «Autoridad de protección de datos», 23 «Sanciones» y 25 «Definición» del Registro Nacional de Bases de Datos.
- **Definiciones del artículo 3:** autorización, base de datos, dato personal, encargado del tratamiento, responsable del tratamiento, titular y tratamiento.
- **Principios del artículo 4:** legalidad, finalidad, libertad, veracidad o calidad, transparencia, acceso y circulación restringida, seguridad y confidencialidad.

**Uso en la interfaz**
- Solo se **parafrasean** esos puntos, con el enlace a la fuente.
- El simulador se apoya en los principios de finalidad (D-FINALIDAD) y de acceso y circulación restringida (P-*) como **analogía pedagógica**, rotulada así; no es una implementación de la ley.

**Decreto 1377 de 2013** (compilado en el Decreto 1074 de 2015). No se pudo consultar en una fuente oficial por un error de certificado TLS; **no se cita**.

## Limitaciones conocidas

- El motor es didáctico: se inspira en PDP/PEP y en la combinación *deny-overrides*, pero no es XACML, ODRL ni ningún producto.
- La diferenciación solo detecta pares de consultas.
- `hash53` con clave no es criptográfico, y la clave del seudónimo viaja en el paquete.
- Los datos sintéticos se pueden leer con las herramientas del navegador; el candado es solo pedagógico.
- El índice de mínimo privilegio depende de la longitud de la ejecución.
- Las políticas son ficticias; no constituyen asesoría legal ni conformidad.

## Apéndice A — Resoluciones de la coplanificación

Revisión crítica de Sonnet sobre el borrador; resolución de Opus. **Lo aceptado ya está incorporado en el cuerpo.**

**A.1 Defectos del borrador, corregidos**
1. **Faltaban reglas.** Se añadieron P-CAT-GOLD, P-CAT-REST, P-OWNER-APPROVE, D-SOD, P-ANA-AGG-SILVER, P-CUS, P-SUPRESION, P-PUBLISH-GOLD y D-HOLD, y las condiciones `area = comercial`.
2. **M09 era imposible**, porque D-FINALIDAD denegaba sobre bronze.clientes. Se resuelve con la vista efectiva y la máscara total en P-ENG-TEMP.
3. **M16 usaba una columna que no existe** en `gold.ventas_ciudad`. Se reformuló sobre Silver.
4. **M19 en v2 no ejercía la diferenciación**: con k=5 se suprimía todo. Se reemplazó por el par «total» / «total sin Cali». El par original pasa a M19c, para enseñar la supresión total.
5. **Los incidentes 1 y 4 no eran observables.**
   - Incidente 1: se añadieron P-CUS y M26.
   - Incidente 4: ahora el efecto es el cambio de razón; el paso a PERMIT solo ocurre con una excepción.
6. **M10 y M11 no podían convivir en una sola ejecución.** Ahora cada fila de la matriz tiene su propia configuración.
7. **P-ANA-VENTAS tenía una proyección vacía.** Se quitó `cliente`.
8. **M22 no podía ocultar solo documento y correo.** Se separó en M22 (8 de 8) y M22b (5 de 8).

**A.2 Semántica aceptada**

| Punto | Resolución | Dónde |
|---|---|---|
| S-01 | Excepción como permiso con alcance y `overrides` | §5.2 |
| S-02 | Fórmula booleana única | §5.2 |
| S-03 | Razones como conjunto, con una principal | §5.2 |
| S-04 | Lógica de tres valores | §5.2 |
| S-06 | PERMIT+O según la lista de obligaciones | §5.2 |
| S-09 | Comodín frente a columnas explícitas | §5.2 |
| S-10 | D-FINALIDAD sobre la vista efectiva y por clasificación | §5.2 |
| S-11 | Usos sobre el valor protegido (I19) | §5.3 |
| S-12 | `row-filter` como uso interno | §5.3 |
| S-13 y S-14 | Orden, escala por columna y acumulación | §5.3 |
| S-15 | `derivedFrom` | §5.3 y M06 |
| S-16 | Precisiones temporales | §5.5 |
| S-17 | Diferenciación con estado y en dos fases | §5.4 |
| S-18 | Supresión por unidades | §5.6 |
| S-19 | Auditoría con `pepSeq` y sin literales; el incidente 8 como detección | §5.4 y §8 |
| S-20 | Roles múltiples | §4.1 |

**A.3 Cuarentena: se modela (decisión de Opus).** Es el comportamiento correcto: el titular con una supresión pendiente no sigue en los agregados analíticos. Solo afecta a las configuraciones que incluyen M14; las demás filas se ejecutan sin M14.

**A.4 Datos fijados (§4.1)**
- Las 12 ventas.
- Los sujetos U-ANA, U-ANX, U-AUD y U-MKT.
- Las finalidades admitidas de `consentimiento_marketing` y de los cuasi-identificadores.

**A.5 Matriz (§4.3)**
- Añadidas: M12b, M17a, M17b, M19c, M22b y M23 a M28.
- Reescritas: M07, M09, M13, M14, M15, M16, M19, M21 y M22.

**A.6 Oráculo**
- **Algoritmo distinto del motor:**
  - decisión por álgebra booleana con máscaras de bits;
  - datos por función por celda;
  - poblaciones como máscaras con `popcount`;
  - agregados recalculados desde las tablas base.
- **Independencia:**
  - redeclara el vocabulario como literales y no importa valores de `contract.ts`; una prueba de deriva compara ambos vocabularios;
  - lo escribe un agente distinto del que escribe el motor, a partir de este texto y sin ver el motor.
- **Alcance:** como en Data Lineage, no cubre los incidentes.

**A.7 Patrones de fuga:** `9001000`, `/\b900100\d{3}\b/`, `/c0\d@correo/` y `/Cliente 0\d/`. Se buscan fuera del `comparator` y en todas las vistas bajo el candado.

**A.8 `e2e-pages/pages.spec.ts`.** El subconjunto de modos se deriva del catálogo con `/laboratorio/i.test(último capítulo)`, y se elimina la condición `s.id === 'data-lineage'`. `catalog.json` no cambia.

**A.9 Glosario.** Términos nuevos, todos con `modules: ['data-governance']`:
`data-governance`, `data-management`, `raci-matrix`, `segregation-of-duties`, `quasi-identifier`, `data-policy`, `deny-overrides`, `policy-decision-point`, `policy-enforcement-point`, `default-deny`, `rbac`, `abac`, `purpose-limitation`, `data-subject-consent`, `data-subject`, `policy-obligation`, `anonymization`, `small-group-suppression`, `differencing-attack`, `k-anonymity`, `legal-hold`, `deferred-deletion`, `data-consumer`, `tamper-evident-log`, `audit-reconciliation`, `policy-exception`, `data-incident`, `governance-metric`, `maturity-model`, `least-privilege` y `reference-oracle`.
- Los términos núcleo siguen la tabla de la revisión: como máximo 2 por capítulo.
- Ningún término presenta la anonimización como garantizada, y `k-anonymity` declara sus límites.

**A.10 Capítulos y variantes**
- Se adopta el mapa de la revisión: de 3 a 5 variantes por capítulo.
- Capítulo 16: casos neutros de la A a la L y cinco actividades de roles:
  1. cola de autorizaciones;
  2. redactar una excepción;
  3. atacante por diferenciación;
  4. comité de cambio;
  5. auditor que concilia.
- El texto exacto de las variantes se fija en el Incremento D.

**A.11 Reparto de la implementación**

| Fase | Responsable | Alcance |
|---|---|---|
| B0 | Opus, en serie | Contratos, utilidades, datos, matriz y pruebas de importación |
| B1 | En paralelo con B2–B4 | PDP (`policy/`) |
| B2 | En paralelo con B1, B3 y B4 | PEP y consultas (`enforce/`, `query/`) |
| B3 | En paralelo con B1, B2 y B4 | Oráculo |
| B4 | En paralelo con B1–B3 | Autorizaciones, excepciones y ciclo de vida |
| B5 | Tras las anteriores | Auditoría, impacto, incidentes, métricas y `runScenario` |
| B-int | Al final | Integración |

B1 a B4 trabajan sobre archivos disjuntos. Las dependencias se inyectan con el patrón `rerun` de Data Lineage.

**A.13 Precisiones al codificar la matriz en B0**
- **Historial de diferenciación:** empieza vacío cuando una versión activa el control. Sin esta regla, las respuestas de v1 en t = 1, que siguen dentro de la ventana de 30 ticks, bloquearían M19-A-v2.
- **Supresión parcial:** es `PERMIT+O` aunque P-SUPRESION no tenga obligaciones, porque la unidad diferida es una obligación pendiente.
- **Orden con empates:** al ordenar por un valor protegido (M25), los empates se resuelven por el orden de las filas en el origen.
- **Aprobador no autorizado:** en `grant-approve`, si ningún permiso aplica por rol o porque el aprobador no es el Owner, la razón es `unauthorized-approver` (M08 y M27).
- **Autorización ausente:** en P-ENG-TEMP, la condición `grant-active` falla con una razón específica: `missing-grant`, `grant-expired`, `grant-revoked` o `grant-not-yet-valid`.
- **Unidades de supresión** (M14). Hay tres tipos:
  - `contacto`: `nombre`, `documento` y `correo` de cada activo de clientes. Se ejecuta de inmediato.
  - `resto`: las demás columnas del titular en cada activo de clientes.
  - `fila`: cada activo de ventas.

  Si una conservación justificada cubre a un titular, se difieren sus unidades `fila` en los activos retenidos y sus unidades `resto`, porque los agregados de las ventas retenidas dependen de ellas. El titular queda en cuarentena hasta que se ejecutan. El orden de las unidades es el del catálogo de activos.
- **Contexto compartido:** `DecisionContext` (en `types.ts`) y `shape.ts` (`usesOf`, `requestedColumns`, `measuredColumns`) los comparten el PDP y el PEP. El oráculo no importa `shape.ts`.
- **Mantenimiento:** la matriz codificada (`domain/data/matrix.ts`) es la fuente de verdad. Esta tabla §4.3 la resume.

**A.14 Resoluciones de Increment B**

B1 y el oráculo B3 detectaron cada uno por su cuenta la incoherencia de M09 y M11a. Opus resuelve:
- **Comodín y D-FINALIDAD.** Con una proyección `*`, D-FINALIDAD no deniega. Las columnas vetadas por finalidad salen de la vista efectiva: el PDP emite un `project-only` sintético con `ruleId: D-FINALIDAD`, salvo que ya exista una proyección equivalente. Con columnas explícitas, D-FINALIDAD sí deniega (M03, M13c). Así se cumple S-09: las columnas efectivas son las permitidas.
- **Supresión sin unidades ejecutables.** Si todas las unidades se difieren, el resultado es DENY con la razón principal `legal-hold`, y `units` se conserva para programar lo diferido. Si alguna unidad se ejecuta, el resultado es PERMIT+O (A.13).
- **Ventana de diferenciación.** Es semiabierta, igual que la vigencia: un registro `Q` está en la ventana si `0 ≤ t − t_Q < DIFF_WINDOW`.
- **`mask(total)`.** Devuelve la cadena fija `'████'`.
- **Finalidades vacías.** Una columna ≥ confidencial con `purposes` vacío no admite ninguna finalidad: falla cerrado.
- **Columna explícita fuera de `project-only`.** La razón es `obligation-unfulfillable`.
- **Supresión parcial que se hace total.** Si un titular difiere todas sus unidades de un activo de clientes, se difieren también `contacto` y `resto`.
- **`population`.** Es evidencia interna para la diferenciación y la auditoría. La interfaz no la muestra al solicitante (I3). B5 la separa del resultado entregado.
- **`clearColumnsFor(subject, asset, ctx, t)`.** Con el tick, solo cuentan las autorizaciones y las excepciones vigentes.

**A.15 Resoluciones de la prueba tripartita (B-int)**

Opus resolvió las discrepancias entre el motor y el oráculo:
- **Razones de un DENY.** Las razones de un DENY incluyen también los permisos y las excepciones que aplicaban. Así se ve que la denegación prevaleció (deny-overrides). Se ordenan por nivel, y la principal es siempre la de mayor nivel. **Se corrige el motor.**
- **Razón principal.** Las razones `exception-expired`, `out-of-scope` y `legal-hold`, cuando acompañan a una decisión con otra razón de decisión, son secundarias. En M13b la principal es `default-deny`, y en M14 (PERMIT+O) es `rule-permit`. Si no se ejecuta ninguna unidad de supresión, la principal es `legal-hold` (A.14). **Se corrige el oráculo.**
- **`catalog-view`.** `columns` lista las columnas del activo: los nombres son metadatos visibles. Lo que se oculta son las estadísticas (`stats: null`). **Se corrige el oráculo.**
- **D-USO-INDIRECTO con permisos indeterminados.** El alcance de comparación sale solo de permisos y excepciones cuya condición es verdadera. Un permiso indeterminado o con la condición falsa no aporta alcance. Si ninguno aplica, D-USO-INDIRECTO no aplica, y la principal es `indeterminate` o `default-deny`. **Se corrige el motor.**
- **Filtro, unión, orden, agrupación o medida sobre una columna que `project-only` elimina.** El resultado es DENY con `obligation-unfulfillable`, por coherencia con A.14: no se puede cumplir la proyección y usar la columna a la vez. **Se corrige el oráculo.**
- **Historial de diferenciación.** Se añade toda respuesta entregada con el control activo y con una población no vacía (§5.4), tenga o no `suppress-small-groups`. **Se corrige el oráculo.**
- **Mutante `sortOriginal`.** Sobrevive en la prueba tripartita, pero lo mata la prueba metamórfica I19. Es un riesgo aceptado.

**A.16 Precisiones finales de la prueba tripartita**
- **`obligation-unfulfillable` solo se evalúa si la combinación habría permitido.** Esta razón describe que no se pueden cumplir las obligaciones de un permiso concedido. En una solicitud que ya está denegada no se añade. Por eso M18 tiene `[exception-permit, indirect-use]`. **Corrección en el oráculo.**
- **La proyección sintética de D-FINALIDAD solo limita la exposición.** Cuando la proyección es comodín, las columnas que D-FINALIDAD veta se quitan de la salida. Aun así, siguen disponibles para filtrar, unir, ordenar o agrupar, sujetas a D-USO-INDIRECTO. Así el comodín se comporta igual que una proyección explícita que no las incluye. A.15 dice que un uso sobre una columna eliminada es `obligation-unfulfillable`, pero eso aplica solo a un `project-only` que venga de una regla o una excepción. No aplica a la proyección sintética (`ruleId: D-FINALIDAD`). **Corrección en el motor.**

**A.17 Integración del Incremento D**
- **Gold tras una supresión.** Los productos Gold son derivados. Cuando el ciclo de vida ejecuta una unidad sobre una tabla base, todo agregado Gold que dependa de ella se recalcula por linaje desde las tablas vigentes; el valor almacenado deja de usarse. Lo mismo ocurre con la cuarentena (A.3). Así el motor y el oráculo coinciden. Antes de esta resolución, el motor dejaba Gold desactualizado y el oráculo lo recalculaba.
- **Detector del incidente 10.** Solo cuenta los accesos que no tienen ningún registro que los respalde (`auditSeq` ausente). Si una entrega se hace desde la caché del incidente 5, conserva el registro de la decisión cacheada y por eso no se atribuye al incidente 10.
- **TTL de la caché del PEP.** Es fijo (`INCIDENT_CACHE_TTL = 3`). El laboratorio lo muestra, pero no se puede editar.
- **Rendimiento (§18).** La medición de D4 dio 23,6 s para el lote oficial de 1 000 titulares, 50 reglas y 5 000 solicitudes. Se optimiza sin cambiar el comportamiento: el hash de la ejecución, la matriz de tres vías y el fuzz deben dar resultados idénticos. Si tras optimizar no se alcanza 1 s, la cifra medida se documenta como limitación con su causa. El objetivo no se rebaja en silencio. **Resultado medido tras optimizar:** el lote oficial pasó de 30,4 s (con las supresiones sin conservación ya incluidas en el lote del laboratorio) a entre 4,0 y 4,3 s, unos 0,8 ms por solicitud, con huellas de ejecución idénticas. **El objetivo de menos de 1 s NO se alcanza.** Lo que queda es trabajo proporcional a las filas de cada consulta (armar las celdas protegidas, unir y agregar sobre miles de filas, ordenar poblaciones), el sellado de la auditoría (serializar, hashear y congelar un registro por solicitud) y la recomposición de los registros del ciclo de vida en cada supresión. Bajar de ahí exige índices por titular y una memoria de resultados de consulta, que son un cambio mayor; no se hizo en este incremento. Las cifras por tamaño están en `bench-results/dg-engine.txt`.

**A.18 Resoluciones de las revisiones R1–R4 (Incremento E)**
- **Supresión denegada (R1-1).** Un DENY solo lleva `units` cuando la combinación habría permitido y lo único que falla es la conservación (razón principal `legal-hold`). Sin permiso de supresión no se planifica ninguna unidad. **Se corrige el motor.**
- **Exposición en agregaciones (R1-2).** En una agregación, la exposición es la proyección más `groupBy`. Las columnas de `groupBy` cuentan como explícitas para D-FINALIDAD y `project-only`. **Se corrige el motor.**
- **Alcance de la autorización (R1-3, I2).** Cuando un permiso aplica gracias a una autorización G, las columnas efectivas y el alcance de D-USO-INDIRECTO son la intersección del objetivo de la regla con `grant.scope.resources`. **Se corrige el motor.**
- **Conservación del titular (R1-4, I9).** La unidad `resto` se difiere ante cualquier conservación en vigor sobre el titular, aunque la solicitud no nombre el activo retenido. **Se corrige el motor.**
- **Catálogo de Gold (R1-5).** Las estadísticas de un activo Gold se calculan por linaje desde las tablas vigentes (A.17). Las estadísticas de columnas de activos agregados solo usan grupos con al menos k titulares distintos; M23 sigue siendo PERMIT sin obligaciones. **Se corrigen motor y oráculo.**
- **Diferenciación en el mismo instante (R1-6).** El historial incluye toda respuesta ya procesada con otro `requestId`, aunque comparta `(t, seq)`. **Se corrigen motor y oráculo.**
- **Metadatos y finalidad (R1-7).** `redact-metadata` también oculta las estadísticas de las columnas que D-FINALIDAD veta para la finalidad de la solicitud. **Se corrigen motor y oráculo.**
- **Razón principal (R1-8).** Entre `indeterminate` y `condition-false` prevalece `indeterminate`. **Se corrigen motor y oráculo.**
- **Auditoría del ciclo de vida (R1-10).** Los registros `lifecycle` usan el titular seudonimizado, igual que los registros `decision`.
- **Varias autorizaciones que fallan.** Se informa una sola razón, por prioridad: revocada, vencida, aún no vigente. Una autorización que coincide en todo salvo en las columnas explícitas añade `out-of-scope` como razón secundaria. **Se corrigen motor (`out-of-scope`) y oráculo (prioridad).**
- **Unidades repetidas.** Una unidad ya ejecutada no se vuelve a diferir. Si una solicitud nueva ejecuta una unidad diferida y era la última pendiente, el titular sale de cuarentena. **Se corrige el oráculo.**
- **Agregación global.** Una agregación sin `groupBy` tiene siempre un grupo, aun sobre cero filas, como en SQL. Con `suppress-small-groups` ese grupo cuenta como suprimido. **Se corrige el oráculo.**
- **Orden de columnas.** Con una proyección explícita, las columnas entregadas siguen el orden pedido. Con `*`, siguen el orden del activo. **Se corrige el oráculo.**
- **Fuzz tripartito.** Se amplía con supresiones, consultas de catálogo, autorizaciones con columnas acotadas, agrupaciones distintas de la proyección y solicitudes con el mismo `(t, seq)`. La comprobación de I18 compara decisiones reevaluadas, no el mismo arreglo.
- **Candado (R2).** Todo capítulo que ofrece una vista oculta todas las claves que esa vista sabe ocultar (prueba estructural). Con el candado, la tarjeta de solicitud muestra el rótulo neutro y no el código Mxx, y un enlace profundo no puede fijar la variante. El contraste del laboratorio nunca muestra valores de población, solo el campo que difiere.
- **Fases en las vistas (R4-M3).** Las fases de la línea de tiempo son las del motor y del comparador. Las demás vistas muestran el estado del instante de la variante y lo dicen de forma explícita; no se animan por fases. Es una desviación de §9–17 aceptada y documentada en `limitaciones.md`.
- **Índice de mínimo privilegio (R3-A6).** Con el incidente 1 el índice puede **subir**, porque el privilegio excesivo se ejerce. El exceso lo detecta la revisión de accesos, no el índice.
- **Excepción del capítulo 4 (R3-C1).** La excepción solo surte efecto porque la clasificación está degradada por el incidente 4. El capítulo lo presenta como señal de alarma, no como camino gobernado, y su justificación se alinea con `analisis-comercial`.
- **Gobernanza frente a gestión (R3-A1).** Gobernanza es quién define, aprueba, versiona y responde por la política. El PDP y el PEP son gestión: aplican esa política. Las fases del motor se rotulan «decisión» y «aplicación».
- **Modos publicados (R4-M6).** Sin cambiar el contrato, `tests/links-modules.test.ts` fija los modos esperados por módulo; `pages.spec` conserva la derivación parcial de A.8.

**A.12 Riesgos aceptados.** Son los de la tabla §6 de la revisión, cada uno con su mitigación. Entre ellos:
- la carga pedagógica de los capítulos 5 y 9;
- que una excepción sobre D-FINALIDAD equivale a cambiar la finalidad (se enseña en el capítulo 14);
- el coste de la regresión, que se controla con los niveles N0 a N5.
