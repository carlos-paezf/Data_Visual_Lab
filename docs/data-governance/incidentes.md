# Incidentes · Data Governance

Los diez incidentes del simulador (especificación §4.4). Cada uno es una **transformación real** del contexto de decisión, del ciclo de vida o del comportamiento de un punto de aplicación (PEP); nunca un cambio de texto. Los datos y las políticas son ficticios: un incidente del simulador ilustra un mecanismo y no afirma nada sobre la seguridad ni el cumplimiento de un sistema real.

## Cómo está construido cada incidente

Cada entrada de `INCIDENTS` (`domain/incidents.ts`) tiene tres piezas verificables:

1. **Activación**: lo que cambia en el motor mientras el incidente está activo (`activateContext`, o un comportamiento del PEP que lee `engine.ts`).
2. **Detector**: una función pura sobre el resultado de `runScenario` que lo identifica y que **no informa nada en una ejecución sana**. Acepta una ventana (`since`) para mirar solo lo posterior a la recuperación.
3. **Recuperación**: lo que devuelve el estado a sano; tras ella, el detector deja de informar sobre lo posterior.

`INCIDENT_CATALOG` es la forma que ve la interfaz (título, activación, efecto, recuperación); `INCIDENTS` añade el detector y la evidencia que se espera al activar y al recuperar.

| n.º | Mecanismo | Dónde vive | Detector |
|---:|---|---|---|
| 1 | Se añade el rol `custodian` a U-ANA | Contexto | Revisión de accesos (roles fuera de la base) |
| 2 | El PEP del tablero entrega sin consultar al PDP | PEP | Conciliación `no-decision` en ese PEP |
| 3 | El registro de uso de la campaña anota `marketing-directo` aunque la decisión fue otra | PEP | Desviaciones de finalidad |
| 4 | `correo` pasa a `interno` en todos los activos | Contexto | Deriva de clasificación |
| 5 | Caché de decisiones del PEP con TTL 3 | PEP | Conciliación `recomputed-deny` con decisión en caché |
| 6 | Copia local de excepciones que no vence | PEP | Conciliación `delivered-after-deny` |
| 7 | `lifecycle-run` no hace nada | Ciclo de vida | Registros fuera de retención |
| 8 | La supresión ignora las conservaciones justificadas | Ciclo de vida | `detectContradictions` (suprimido y conservado a la vez) |
| 9 | `D-USO-INDIRECTO` desactivada | Contexto | Sondas M16, M17a y M18 contra el PDP |
| 10 | Cada segundo registro de un PEP se pierde en silencio | PEP | Huecos de `pepSeq` y accesos sin ningún registro |

## Cómo se prueban

- `tests/dg-b5-incidents.test.ts`: para cada incidente, (1) sano, el detector no informa; (2) activo, se observa el efecto y el detector lo informa; (3) recuperado, el estado es sano y el detector, sobre lo posterior, no informa. También comprueba que hay diez, cada uno con sus seis campos de texto.
- `tests/dg-e-detectors.test.ts`: el guion del capítulo 14 (incidentes 5 y 6) no se atribuye al incidente 10. Con la caché del incidente 5 una entrega conserva el `auditSeq` de la decisión cacheada: no es evidencia perdida (A.17).
- `tests/dg-e-audit-detector.test.ts`: la actividad 5 del laboratorio («auditor que concilia») obtiene lo que se detectó del detector real, no del rótulo del expediente.
- `tests/dg-docs.test.ts`: la zona generada de este documento sale de `INCIDENT_CATALOG` y de la ejecución real del guion de cada capítulo (`detectAll`). Si un detector deja de informar un incidente en todos los capítulos, la prueba falla.

## Dónde se ve cada incidente en la interfaz

La última tabla del documento (zona generada) lo calcula desde los guiones. En resumen:

- Un capítulo activa los incidentes de su guion principal: el 1 en el capítulo 15, el 3 en los capítulos 7 y 11, el 4 en el capítulo 4, el 5 y el 6 en el capítulo 14 y el 10 en el capítulo 13 (que lo recupera dentro del mismo guion).
- El capítulo 10 usa dos guiones propios (`INC7_SCRIPT` e `INC8_SCRIPT` en `state/models/lifecycle.ts`) para los incidentes 7 y 8, que su vista de ciclo de vida compara con el flujo sano.
- La actividad 5 del laboratorio («auditor que concilia») oculta en cada expediente uno de los incidentes 2, 5, 6 o 10, o ninguno, y el detector real decide qué se encontró.
- **El incidente 9 (`indirect-exposure`) no lo activa ninguna vista.** Solo lo ejercitan las pruebas del dominio (`tests/dg-b5-incidents.test.ts`) y la matriz (M16, M17a y M18 sirven de sonda). Sigue siendo parte del catálogo y de la ejecución, pero un estudiante no lo ve activarse en la aplicación.

## Qué no cubre

- **El oráculo no cubre los incidentes** (A.6): reimplementa la decisión y la entrega, no el comportamiento defectuoso de un PEP. Los incidentes se comprueban con la evidencia de activación y de recuperación.
- **El TTL de la caché del incidente 5 es fijo** (`INCIDENT_CACHE_TTL = 3`). El laboratorio lo muestra, pero no se puede editar.
- Los detectores son los del simulador: no sustituyen la monitorización de un sistema real.

## Catálogo generado

<!-- generado:incidentes:inicio -->
Zona generada desde `domain/incidents.ts` (`INCIDENT_CATALOG` e `INCIDENTS`), de los guiones de los capítulos y de la ejecución real de cada uno (`runScript` y `detectAll`); no la edite a mano: regénerelo con `UPDATE_DG_DOCS=1 npx vitest run tests/dg-docs.test.ts`.

Total: 10 incidentes. Sin ninguna vista que los active: `indirect-exposure`.

| n.º | clave | incidente | activación | efecto | recuperación | evidencia al activarse | evidencia tras recuperar | capítulos cuyo guion lo activa | capítulos donde un detector lo informa en ese guion | expedientes de la actividad 5 del laboratorio |
|---:|---|---|---|---|---|---|---|---|---|---|
| 1 | `excessive-permissions` | Permisos excesivos | U-ANA recibe el rol custodian. | M26 pasa de DENY a PERMIT+O (P-CUS) y cae el índice de mínimo privilegio. | Se retira el rol; la revisión de accesos deja de señalarlo. | La revisión de accesos informa un rol fuera de la base; la solicitud de M26 se permite. | La revisión de accesos no informa nada; la solicitud vuelve a denegarse. | 15 | 15 | — |
| 2 | `unauthorized-access` | Acceso sin autorización | El PEP del tablero no consulta al PDP. | Hay entregas sin decisión (y sin supresión de grupos pequeños); la conciliación las detecta. | Se reconecta el PEP: toda entrega vuelve a tener su decisión. | La conciliación informa accesos del PEP del tablero sin registro de decisión. | Las solicitudes posteriores a la recuperación tienen decisión y la conciliación no informa nada. | — | — | 5 |
| 3 | `purpose-change` | Cambio de finalidad | La campaña usa datos obtenidos para analisis-comercial. | El uso registrado de la campaña no coincide con la finalidad de la decisión. | Se deniega el uso desviado y se registra la desviación: el uso registrado vuelve a coincidir. | El registro de uso informa una finalidad usada distinta de la decidida. | Los usos posteriores coinciden con la finalidad decidida. | 7, 11 | 7, 11 | — |
| 4 | `misclassification` | Clasificación incorrecta | correo se reclasifica como interno. | D-FINALIDAD deja de aplicar: la razón principal de M03 pasa a default-deny; con una excepción que cubra correo, a PERMIT+O. | Se reclasifica y se analiza el impacto sobre los consumidores. | La deriva de clasificación informa correo como interno en los activos que lo tienen. | La clasificación coincide con la base y M03 vuelve a denegarse por D-FINALIDAD. | 4 | 4 | — |
| 5 | `revocation-not-applied` | Revocación no aplicada | El PEP guarda decisiones en caché con TTL = 3. | Tras revocar G1 en r, el PEP sigue entregando en [r, tCaché + 3). | Se invalida la caché: el PEP vuelve a consultar al PDP. | La conciliación informa entregas servidas desde la caché que un PDP sano deniega. | Tras invalidar la caché, la solicitud posterior a la revocación se deniega y no hay hallazgos nuevos. | 14 | 14 | 1 |
| 6 | `expired-exception` | Excepción vencida | Un PEP con una copia local desactualizada usa EX-01 después de su vencimiento. | El PDP deniega pero el PEP entrega; la conciliación lo detecta. | Se retira la copia vencida: el PEP aplica la decisión del PDP. | La conciliación informa una entrega cuyo registro de decisión es DENY. | Sin la copia local, la solicitud vencida no se entrega y no hay hallazgos nuevos. | 14 | 14 | 4 |
| 7 | `retention-exceeded` | Retención excedida | El ciclo de vida no se ejecuta. | Quedan datos fuera de retención. | Se ejecuta el ciclo de vida y se suprime lo vencido. | El recuento de registros fuera de retención es mayor que cero. | Tras ejecutar el ciclo, no queda nada fuera de retención. | 10 (detector 7) | 10 (detector 7) | — |
| 8 | `improper-deletion` | Eliminación indebida | Se suprimen las ventas de C05 ignorando H-01. | El detector de I9 informa suprimido ∧ conservado. | Se restauran las unidades desde la copia de conservación y vuelven a quedar diferidas. | detectContradictions informa unidades ejecutadas bajo una conservación en vigor. | Tras restaurar, el detector no informa nada y las unidades están diferidas con su razón. | 10 (detector 8) | 10 (detector 8) | — |
| 9 | `indirect-exposure` | Exposición indirecta | Se desactiva D-USO-INDIRECTO. | M16, M17a y M18 dejan de denegarse por uso indirecto. | Se reactiva la regla. | Las sondas M16, M17a y M18 no devuelven indirect-use. | Las tres sondas vuelven a devolver indirect-use. | — | — | — |
| 10 | `missing-audit-evidence` | Falta evidencia de auditoría | El registro de un PEP falla en silencio. | Huecos en pepSeq y accesos sin registro. | Se reprocesa lo perdido y se marca el hueco como cerrado. | Hay huecos de pepSeq y accesos del PEP sin registro de decisión. | Los registros reprocesados ocupan los huecos y la conciliación no informa nada. | 13 | — | 3 |
<!-- generado:incidentes:fin -->
