# Limitaciones · Data Governance

Límites conocidos y aceptados del noveno simulador. Cada uno indica su origen y por qué no se corrige. La lista de la especificación (sección «Limitaciones conocidas») es el punto de partida; este documento la amplía con lo que se midió y decidió en los Incrementos B a D y E1.

Estados: **Limitación aceptada**, **Riesgo aceptado** o **Corregida**.

## De lo que el simulador es y no es

- **No es una plataforma de cumplimiento.** El simulador no certifica nada, no afirma conformidad legal y no ofrece seguridad real. Las políticas, los usuarios y los datos son ficticios y viajan en el paquete de la aplicación. **[Limitación aceptada]** Origen: especificación §0.
- **El modelo no es XACML ni ODRL.** El motor se inspira en los puntos de decisión y de aplicación (PDP y PEP) y en la combinación «la denegación prevalece», pero no implementa XACML, ODRL ni ningún producto. No hay obligaciones de usuario arbitrarias, ni delegación, ni un lenguaje de políticas: el vocabulario es cerrado (`domain/contract.ts`). **[Limitación aceptada]** Origen: especificación, «Limitaciones conocidas».
- **Marco normativo.** La Ley Estatutaria 1581 de 2012 se cita solo como en la especificación §21: fuente de la Secretaría General del Senado (http://www.secretariasenado.gov.co/senado/basedoc/ley_1581_2012.html), consultada el 2026-12-10, y solo lo verificado allí (los títulos de los artículos 1 a 30, las definiciones del artículo 3 y los principios del artículo 4), parafraseado. El simulador se apoya en los principios de finalidad y de acceso y circulación restringida como **analogía pedagógica**, rotulada así; no es una implementación de la ley ni asesoría legal. El Decreto 1377 de 2013 no se pudo consultar en una fuente oficial y no se cita. **[Limitación aceptada]** Evidencia: `tests/dg-docs.test.ts`.
- **Los datos sintéticos se pueden leer.** Con las herramientas del navegador se leen los datos y la clave del seudónimo. El candado de evaluación oculta respuestas en pantalla, con rótulos neutros («Variante X», «Caso X»), y es un control de aula, no de seguridad. **[Limitación aceptada]** Evidencia de ausencia de fugas visibles: pruebas `dg-c-view`, `dg-d1-chapters`, `dg-d2-content` y `dg-d3-content`.

## De la privacidad y la protección de datos

- **Enmascarar no es anonimizar.** La máscara reduce lo que se ve de un campo, no el vínculo entre filas y personas: con los datos canónicos cada titular sigue siendo distinguible tras enmascarar. El simulador lo muestra con cifras del motor y nunca presenta una técnica como anonimización. **[Limitación aceptada, es el contenido del capítulo 9]**
- **Un umbral k no basta.** `suppress-small-groups` cuenta titulares distintos y suprime grupos menores que k (3 en v1, 5 en v2), pero eso no impide que la diferencia entre dos respuestas válidas aísle a un titular (M19 y M19c). La diferenciación solo detecta **pares de consultas** dentro de una ventana (`DIFF_WINDOW = 30` ticks, `DIFF_HISTORY = 64` respuestas por sujeto y finalidad); no detecta combinaciones de tres o más consultas ni ataques de reidentificación por otras vías. **[Limitación aceptada]** Origen: especificación, «Limitaciones conocidas».
- **El seudónimo.** `hash53` con clave no es criptográfico y la clave viaja en el paquete. Sin la clave, el seudónimo con clave no se revierte *dentro del modelo* (I15); el seudónimo sin clave se revierte por diccionario. Seudonimizar no es anonimizar. **[Limitación aceptada]**

## Del modelo de decisión y de los datos

- **TTL fijo.** La caché de decisiones del PEP en el incidente 5 tiene un TTL fijo (`INCIDENT_CACHE_TTL = 3`). El laboratorio lo muestra, pero no se puede editar, así que no se explora cómo cambia la ventana de exposición con otro TTL. **[Limitación aceptada]** Origen: A.17.
- **`exceptionsToReview` queda vacío con los datos canónicos.** El informe de impacto (M15) señala una excepción solo si cancela una regla que cambia entre v1 y v2. Con la política y las excepciones canónicas ninguna lo hace, así que `ImpactReport.exceptionsToReview` es `[]` en todos los capítulos y en el comité del laboratorio. La señal existe y está probada con excepciones construidas a propósito (`dg-b4-exceptions`, `dg-b5-metrics`); el indicador «excepciones por revisar» es otra señal y cuenta toda excepción viva creada con otra versión. Quien use el simulador no ve la lista llena sin construir un caso propio. **[Limitación aceptada]** Evidencia: `tests/dg-docs.test.ts`.
- **El índice de mínimo privilegio depende de la longitud de la ejecución** y cuenta cuádruplas (sujeto, activo, operación, finalidad) en lugar de las triplas de la especificación: con triplas, dar un rol a U-ANA no cambia lo alcanzable y el incidente 1 no sería observable. **[Limitación aceptada]** Decisión de B5, documentada en `domain/metrics.ts`.
- **El oráculo no cubre los incidentes** (A.6). Reimplementa la decisión y la entrega, no el comportamiento defectuoso de un PEP. Los incidentes se comprueban con la evidencia de activación y de recuperación ([incidentes.md](incidentes.md)). **[Limitación aceptada]**
- **La cuarentena** del titular con una supresión pendiente (A.3) solo afecta a las configuraciones que incluyen M14; es una decisión de modelado, no una regla universal. **[Limitación aceptada]**
- **Gold es un derivado recalculado**, no almacenado, tras una supresión (A.17). El simulador no modela almacenamiento físico ni copias de seguridad. **[Limitación aceptada]**
- **El catálogo de Gold solo resume grupos que alcanzan el umbral k** (A.18). Con la política v2 (k = 5) ningún grupo de Gold llega al umbral, así que sus estadísticas quedan vacías y la interfaz lo dice. Es una protección, no un fallo, pero empobrece la vista del catálogo en v2. **[Limitación aceptada]**
- **Las vistas no se animan por fases** (A.18). Solo el motor de políticas y el comparador cambian con la línea de tiempo. Las demás vistas muestran el estado en el instante de la variante y lo avisan. Es una desviación aceptada de §9–17. **[Desviación aceptada]**
- **El incidente 9 (exposición indirecta) no se activa desde ninguna vista.** Está en el dominio, en el detector y en las pruebas, pero quien use la interfaz no puede provocarlo. **[Limitación aceptada]**
- **La comprobación de I18 reevalúa todas las decisiones pasadas** en cada análisis de impacto, así que su coste crece con el número de solicitudes. **[Limitación aceptada]**

## De las pruebas

- **El mutante `sortOriginal` solo lo cubre I19.** Sobrevive a la matriz tripartita porque M25 ordena por una columna cuyo orden original coincide con el orden estable de las filas empatadas, y ordenar por una columna seudonimizada no es comparable con el oráculo. Lo mata la prueba metamórfica I19 de `tests/dg-b2-mutants.test.ts`. **[Riesgo aceptado]** Origen: A.15; `tests/dg-bint-mutants.test.ts` fija la supervivencia y deja un `it.todo` para retirarla.
- **Cobertura diferencial acotada.** El fuzz motor ↔ oráculo usa 200 semillas (600 verificadas a mano en E) con vocabulario reducido; no es exhaustivo. Desde A.18 genera lecturas, agregaciones con `groupBy` distinto de la proyección, consultas de catálogo, supresiones repetidas con y sin permiso y con y sin conservación, autorizaciones con columnas acotadas y solicitudes con el mismo `(t, seq)`, y compara razones completas y orden de columnas. Antes de A.18 solo generaba lecturas, y por eso no detectó los defectos que encontró la revisión R1. **[Limitación aceptada]**

## Del rendimiento (§18)

**El objetivo oficial de §18 no se alcanza.** El lote oficial (1 000 titulares, 50 reglas y 5 000 solicitudes) debía tardar menos de 1 s y el motor lo hace en varios segundos (cifras abajo). Se optimizó sin cambiar el comportamiento: pasó de 30,4 s a entre 4,0 y 4,3 s (unos 0,8 ms por solicitud) con huellas de ejecución idénticas (A.17). Lo que queda es trabajo proporcional a las filas de cada consulta, el sellado de la auditoría (serializar, hashear y congelar un registro por solicitud) y la recomposición de los registros del ciclo de vida en cada supresión. Bajar de ahí exige índices por titular y una memoria de resultados de consulta, un cambio mayor que no se hizo. El objetivo no se rebajó en silencio. **[Limitación aceptada]**

<!-- generado:rendimiento:inicio -->
Zona generada desde `bench-results/dg-engine.txt` (`bench/dg-engine.bench.ts`, sin aciertos de caché y con semilla nueva por repetición); no la edite a mano: regénerelo con `UPDATE_DG_DOCS=1 npx vitest run tests/dg-docs.test.ts`.

Objetivo oficial de §18 (1 000 titulares, 50 reglas y 5 000 solicitudes en menos de 1 000 ms): el motor tarda una mediana de **4269 ms**. Veredicto del benchmark: **NO CUMPLE**.

| escalón | titulares | solicitudes | reglas | motor (mediana) | por solicitud | oráculo (mediana) |
|---|---:|---:|---:|---:|---:|---:|
| pequeño | 50 | 200 | 24 | 89 ms | 0.45 ms | 89 ms |
| medio | 200 | 500 | 24 | 262 ms | 0.52 ms | 1258 ms |
| medio-largo | 200 | 2000 | 24 | 865 ms | 0.43 ms | 4427 ms |
| oficial (1000 titulares, 50 reglas), 1000 solicitudes | 1000 | 1000 | 50 | 1259 ms | 1.26 ms | no medido |
| OFICIAL §18 (1000 titulares, 50 reglas, 5000 solicitudes) | 1000 | 5000 | 50 | 4269 ms | 0.85 ms | no medido |
| sonda experimental (2000 titulares) | 2000 | 500 | 50 | 701 ms | 1.40 ms | no medido |
| sonda EXPERIMENTAL (10 000 titulares, solo 100 solicitudes) | 10000 | 100 | 50 | 867 ms | 8.67 ms | no medido |
<!-- generado:rendimiento:fin -->

- **El lote oficial y el experimental solo se miden en Node.** La interfaz no los ofrece: el formulario del laboratorio solo ofrece lo que `bench-dg-ui` midió (§18). Los 10 000 titulares y 20 000 solicitudes experimentales se miden con sondas (10 000 titulares con 100 solicitudes), nunca completos; el oráculo solo se mide hasta 200 titulares. **[Limitación aceptada]**
- **Capacidad de la interfaz.** El formulario del laboratorio (capítulo 16) admite como máximo **400 titulares, 500 solicitudes y 50 reglas** (`LAB_UI_CAPACITY`), siempre sujetos al estimador. Cada tope es el mayor valor con el que `scripts/bench-dg-ui.mjs` ejecutó un lote aceptado, en Chromium y WebKit, en `bench-results/dg-ui-produccion.json` (400 titulares con 150 solicitudes y 24 o 50 reglas; 500 solicitudes con 200 titulares, y con 100 titulares y diferenciación; 50 reglas con 200 y con 400 titulares). `tests/dg-d4-lab.test.ts` falla si la medición vigente deja de cubrir un tope o si el estimador de la medición difiere del actual. **[Limitación aceptada]**
- **El estimador del laboratorio es grueso.** `LAB_COST_COEFFICIENTS` se recalibró tras la optimización del motor: el motor bajó de 1,4 a 0,4 ms por solicitud con 50 titulares y de 4,7 a 0,9 con 1 000 (en Node, `dg-engine.txt`), mientras que el **oráculo no cambió y domina** (más de 1 s en 200 titulares con 500 solicitudes; unos 3 s con 400 y 300). El modelo sobrestima los lotes largos (el costo por solicitud cae con muchas solicitudes, porque se repiten formas de consulta) y las reglas (24 y 50 cuestan casi lo mismo; 8 cuestan mucho menos). El factor ×1,5 es margen para un equipo cargado o más lento, no un costo medido: con la máquina ocupada las mediciones de Node llegaron a triplicarse. En equipos más lentos el límite efectivo es menor, y el tiempo real se mide y se muestra al ejecutar. **[Limitación aceptada]** Evidencia: `bench-results/dg-ui-calibracion.json` y `dg-ui-calibracion-reglas.json` (medidos con el estimador desactivado a propósito para llegar a lotes que hoy se rechazan) y la nota `source` de `LAB_COST_COEFFICIENTS`.
- **Laboratorio síncrono.** El cálculo corre en el hilo principal, sin Web Workers; por eso el estimador avisa por encima de `LAB_WARN_MS` (1 000 ms) y rechaza por encima de `LAB_REJECT_MS` (3 000 ms). **[Limitación aceptada]**
- **Cambiar de capítulo, paso o modo** tiene una mediana de 100 ms o menos en Chromium y WebKit en las mediciones de `bench-results/dg-ui-produccion.json`, sobre un equipo concreto. **[Verificado en este equipo]**
- **Navegadores.** La interfaz se verificó con Playwright en Chromium y WebKit. Firefox no arranca en el equipo de desarrollo y no se ha verificado. **[Limitación aceptada]**

## De la publicación

- **Aún no está publicado en GitHub Pages.** `src/platform/catalog.ts` lo declara `available`, pero el despliegue verificado es anterior; publicarlo (y la configuración del origen en Settings → Pages) es decisión del propietario. **[Pendiente del propietario]**
- **La comprobación de modos de `e2e-pages` no puede inferir el modo «laboratorio» desde el último capítulo.** Siete de los nueve módulos publican un capítulo final «Laboratorio» y también el modo `laboratory`; el catálogo (`schemaVersion` 1) no expone nada que distinga ambos casos. La prueba exige lo que sí se deduce: sin el modo `laboratory`, el último capítulo es un laboratorio y los modos son los tres restantes; con él, los cuatro. No detecta un módulo que pierda el modo `laboratory` por error. **[Limitación aceptada]** Cambiarlo exigiría ampliar el contrato público, fuera de esta fase.
- **Sin red ni servicios.** Todo se ejecuta en el navegador, sin backend, red ni IA. **[Limitación aceptada]**
