# Incidentes · Data Lineage

Catálogo de los 12 incidentes del simulador (§4.4 y A8 de la especificación). Un incidente es una falla reproducible del pipeline o de su linaje: se **activa** transformando la configuración del pipeline (y, en algún caso, la resolución de las consultas), deja una **firma** observable (evidencia que un detector lee en la ejecución, no solo texto) y se **recupera** con otra transformación que hace desaparecer esa firma.

- **Activación y recuperación:** cada incidente declara ambas como pasos sobre la configuración; el motor real vuelve a ejecutarse y el detector compara la base, el estado activado y el recuperado. El resultado es «consistente» solo si la firma no existe en la base, aparece al activar, desaparece al recuperar y toda la evidencia declarada se observó.
- **Evidencia:** la clave `present` es la firma y es la única que se exige al combinar incidentes; las cifras absolutas solo se exigen cuando el incidente corre en solitario. Ningún mensaje contiene valores de celda.
- **Combinaciones:** los incidentes se pueden combinar de dos en dos o más (capítulo 16, Laboratorio), salvo los pares incompatibles de la tabla: sus efectos se anulan o se enmascaran, y el motor o el detector no podrían observar la firma de uno de ellos.
- **Dependencias inyectadas:** los detectores reciben `runPipeline` y `queryLineage` por inyección; esta documentación los ejecuta con el motor y las consultas reales sobre el escenario S0.

La tabla sale de `domain/incidents.ts`; esta prosa es manual. La prueba `tests/dl-docs.test.ts` falla si la zona generada queda vieja.

<!-- generado:incidentes:inicio -->
Zona generada desde `domain/incidents.ts` (`INCIDENTS`, `INCOMPATIBLE_PAIRS`) y de la ejecución real de cada incidente (`runIncident` con el motor y las consultas reales sobre el escenario S0); no la edite a mano: regénerelo con `UPDATE_DL_DOCS=1 npx vitest run tests/dl-docs.test.ts`.

Total: 12 incidentes y 8 pares incompatibles.

### Catálogo

| id | clave | incidente | causa | impacto | evidencia declarada | recuperación | límites |
|---:|---|---|---|---|---|---|---|
| 1 | `missing-dependency` | Dependencia ausente del catálogo | Un proceso lee una tabla que el catálogo no declara. | El catálogo subestima las dependencias: un análisis de impacto basado solo en él omitiría ese camino. | la firma del incidente es observable; al menos una arista confirmada por la ejecución y ausente del catálogo, con aviso de discrepancia | Se declara la dependencia: el catálogo concuerda con la ejecución. | Se simula retirando una arista del catálogo; no se analiza SQL (A13). |
| 2 | `stale-lineage` | Linaje desactualizado | Nadie retiró del catálogo una dependencia vieja. | Un análisis de impacto sobreestima el alcance: avisa de efectos que no existen. | la firma del incidente es observable; una arista declarada sin respaldo de ninguna ejecución reciente; se muestra la ejecución que lo demuestra | Se retira la dependencia vieja del catálogo. | La contradicción se mide con la última ejecución exitosa con evidencia completa. |
| 3 | `wrong-version` | Versión equivocada en la consulta histórica | La consulta histórica resuelve «la última versión» de cada tabla en lugar de las versiones que registró la ejecución. | Las contribuciones no reconstruyen el valor histórico (I5 lo detecta). | la firma del incidente es observable; la reconstrucción de la versión histórica no coincide con su valor; el total registrado de la versión 1 es 280 000; la suma reconstruida con la versión equivocada es 295 000 | La consulta resuelve con las versiones registradas por la ejecución (run-recorded). | El modo `naive-latest` existe solo para reproducir este incidente. |
| 4 | `join-duplication` | Duplicación por join | C01 aparece dos veces en CRM: el join multiplica sus ventas (fan-out). | Bogotá 275 000 y Total 380 000; T001 contribuye dos veces, por dos caminos. | la firma del incidente es observable; el join declara filas adicionales por multiplicidad; alguna fuente contribuye más de una vez; el total vigente es 380 000; T001 aporta dos veces al total; los contribuyentes distintos siguen siendo 4 | Se deduplica la dimensión antes del join. | La multiplicidad es declarada (I2): el motor la informa, no la oculta. |
| 5 | `propagated-error` | Error propagado desde el origen | Error de captura: T007 = 550 000 en lugar de 55 000. | Cali, el Total, el Tablero y el Reporte quedan mal: la causa está dos pasos más arriba. | la firma del incidente es observable; la causa raíz es la fila T007; el error se propaga a algún nodo aguas abajo; el total observado es 775 000; el total esperado es 280 000; T007 explica exactamente la diferencia | Se corrige T007 en una época posterior y se reprocesa. | La causa raíz se busca contra el valor de la versión base; sin referencia el motor no adivina. |
| 6 | `evidence-loss` | Pérdida de evidencia de ejecución | Se pierde el registro de las ejecuciones de integración. | Las aristas que solo respaldaba esa evidencia pasan de confirmadas a declaradas o desconocidas, con su motivo. | la firma del incidente es observable; hay aristas degradadas (declaradas o desconocidas) por evidencia perdida; ninguna arista degradada queda sin motivo | Se restaura el registro de las ejecuciones de integración. | Los valores no cambian: cambia cuánto se puede afirmar (I20: no se pierde ninguna arista). |
| 7 | `source-removed` | Fuente retirada | Se retira la fuente Ventas. | La ingesta falla y el impacto descendente lista todo lo que depende de Ventas, hasta los consumidores. | la firma del incidente es observable; la ejecución de ingesta falla; el impacto descendente alcanza a los dos consumidores | Se restaura la fuente Ventas (se retira el retiro). | No se propagan borrados: es una falla de ingesta, no una eliminación de datos. |
| 8 | `cyclic-dependency` | Dependencia cíclica declarada | El catálogo declara que Silver depende de Gold, que depende de Silver. | Los recorridos deben terminar y el ciclo se informa con su camino (I8). | la firma del incidente es observable; el recorrido termina; se informa al menos un ciclo; el ciclo viene con su camino testigo; el recorrido respeta maxDepth | Se corrige la declaración: se retira la arista cíclica. | El motor ejecutado es un DAG; el ciclo vive en los metadatos declarados. |
| 9 | `conflicting-duplicate` | Duplicado contradictorio | Llega un reenvío de T001 con un importe distinto. | Solo una copia contribuye; la otra queda como evidencia `duplicate-of` con conflicto, y nada se descarta en silencio. | la firma del incidente es observable; al menos un duplicado difiere en contenido; solo una copia de T001 contribuye | Se corrige la fuente: se retira el reenvío contradictorio. | La política (keep-first o keep-last) decide qué valor contribuye; el agregado cambia si el contenido difiere. |
| 10 | `restricted-propagation` | Propagación de un atributo restringido | El pipeline proyecta `documento` hasta Gold (`PipelineOptions.restrictedToGold`): el motor lo calcula y emite la arista `value` silver → gold. | La clasificación se propaga por aristas `value`: Gold queda restringido; el rol analista ve «columna restringida» y nunca el valor, y el auditor solo la máscara. | la firma del incidente es observable; hay nodos restringidos aguas abajo, en Gold; el rol analista nunca ve un valor restringido; el rol auditor nunca ve un valor restringido completo (solo la máscara) | Gold deja de proyectar `documento` (restrictedToGold = false). | La redacción es pedagógica, no una medida de seguridad (A6). En Gold `documento` es el mínimo del grupo (un representante), no una agregación de negocio. |
| 11 | `hidden-dependency` | Dependencia oculta | Un proceso lee sin emitir las aristas de integración (dependencia dinámica). | El impacto efectivo supera al potencial: `falseNegatives ≠ ∅` indica linaje incompleto. | la firma del incidente es observable; el impacto efectivo contiene celdas que el potencial no alcanzó; hay ejecuciones con lecturas no declaradas | Se emite la lectura y se declara de nuevo: se retiran las brechas de emisión y las aristas de integración quitadas del catálogo. | La brecha se simula con `emissionGaps` y retirando esas aristas del catálogo declarado; el cálculo es el mismo, solo se deja de emitir y de declarar. |
| 12 | `schema-drift` | Deriva de esquema | La fuente renombra `importe_cop` a `monto_cop` (E5). | La validación falla con `column-not-found`; el resto queda omitido y Gold e indicadores quedan desactualizados. El motor no adivina el renombre. | la firma del incidente es observable; una operación falla con column-not-found sobre importe_cop; las operaciones siguientes quedan omitidas; hay productos desactualizados; raw.transacciones tiene una versión nueva con esquema distinto | Se declara el alias: una época posterior devuelve el nombre original. | La inferencia `rename-position` solo sugiere; nunca se aplica al motor. |

### Pares incompatibles

| incidentes | motivo |
|---|---|
| 2 y 11 | una ejecución con lecturas no declaradas (11) impide afirmar que una arista declarada esté contradicha: pasa a `unverifiable` y la firma de 2 (`contradicted-by-run`) no se observa |
| 4 y 12 | la deriva de esquema (12) detiene la validación y deja omitida la integración: no hay join, ni multiplicidad que observar |
| 5 y 6 | la causa raíz (5) reconstruye la cadena hasta el origen y atraviesa la integración, cuya evidencia se perdió (6): la consulta es `not-evaluable` |
| 6 y 11 | sin procedencia por fila de la integración (6) el impacto potencial se ensancha a toda la columna y absorbe los falsos negativos que 11 necesita observar |
| 7 y 11 | con Ventas retirada (7) la última época falla en la ingesta: no hay una ejecución completa cuyo impacto efectivo contrastar con el potencial |
| 7 y 12 | tras retirar Ventas (7) el renombre (12) no tiene fuente que alterar y el motor rechaza la configuración |
| 9 y 12 | el renombre (12) hace fallar la validación antes de la deduplicación: no hay duplicados contradictorios que observar |
| 11 y 12 | la deriva (12) detiene la validación y deja omitidas la integración y la agregación: no hay lectura que ocultar ni impacto efectivo que comparar |

### Ejecución contra el motor

Afirmaciones de evidencia cumplidas en la activación y tras la recuperación; «consistente» significa que la firma no existe en la base, aparece al activar, desaparece al recuperar y toda la evidencia declarada se observó.

| id | clave | evidencia en la activación | evidencia tras recuperar | consistencia |
|---:|---|---|---|---|
| 1 | `missing-dependency` | 2/2 | 2/2 | consistente |
| 2 | `stale-lineage` | 3/3 | 2/2 | consistente |
| 3 | `wrong-version` | 4/4 | 3/3 | consistente |
| 4 | `join-duplication` | 6/6 | 3/3 | consistente |
| 5 | `propagated-error` | 6/6 | 2/2 | consistente |
| 6 | `evidence-loss` | 3/3 | 2/2 | consistente |
| 7 | `source-removed` | 3/3 | 2/2 | consistente |
| 8 | `cyclic-dependency` | 5/5 | 2/2 | consistente |
| 9 | `conflicting-duplicate` | 3/3 | 2/2 | consistente |
| 10 | `restricted-propagation` | 4/4 | 4/4 | consistente |
| 11 | `hidden-dependency` | 3/3 | 2/2 | consistente |
| 12 | `schema-drift` | 5/5 | 2/2 | consistente |
<!-- generado:incidentes:fin -->
