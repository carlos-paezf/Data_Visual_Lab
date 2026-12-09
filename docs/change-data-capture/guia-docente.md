# Guía docente · Carga completa, carga incremental y CDC

Generada desde `src/simulations/change-data-capture/content/chapters/*.ts`. No la edite a mano: regénerelo con `UPDATE_CDC_DOCS=1 npx vitest run cdc-docs`. Las cifras de la conclusión salen del motor.

Capítulos: 16 (disponibles: 2). Preguntas: 6.

## Guía por capítulo

### Capítulo 1 · Fundamentos

**Objetivo:** Comparar el destino de la carga completa (Full Load), la carga incremental y la captura de cambios (CDC) al mismo corte y explicar por qué una de las tres diverge del origen.

**Pregunta guía:** ¿Qué destino difiere del origen cuando se eliminó una fila, y por qué?

**Prerrequisito:** Simuladores Batch vs. Streaming (tiempo de evento y de procesamiento) y ETL vs. ELT (extracción y carga). Este caso usa otros importes que el de ETL vs. ELT.

**Vistas:** Comparador de estrategias · Diagrama · Matriz de reconciliación (abre en «Comparador de estrategias»)

**Variantes:**

- `base` · Base: las tres estrategias: Única variante: lo que se compara es la estrategia, no el guion. Las tres leen el mismo origen y se evalúan al mismo corte.

**Guion sugerido**

- Antes de reproducir, pida predecir cuántas filas y cuántos COP tendrá cada destino al final.
- Abra el Comparador de estrategias en la última operación: las tres tablas están al mismo corte y la divergencia se mide contra el oráculo.
- Retroceda hasta la operación del DELETE (C103) y siga qué hace cada estrategia con ella.
- Abra la Matriz de reconciliación: la categoría de cada clave se muestra con texto e icono, no solo con color.

**Conclusión del capítulo:** Al mismo corte (42.000 ms) el origen confirmado tiene 5 filas y 290.000 COP. La carga completa deja 5 filas y 290.000 COP y CDC deja 5 filas y 290.000 COP: ambas coinciden con el origen. La incremental por marca temporal deja 6 filas y 365.000 COP: la clave T003 se eliminó en el origen y el destino la conserva, una divergencia de 75.000 COP, porque un DELETE no deja una fila con marca temporal que la consulta pueda leer. Volumen leído de la tabla: 5 filas la carga completa, 8 la incremental y 0 CDC, que lee el log y aplica 9 eventos.

**Limitaciones**

- Principio general: las tres estrategias no son rivales absolutos. La carga completa es simple y correcta pero costosa; la incremental ahorra volumen y exige un cursor fiable; CDC captura también eliminaciones y exige acceso al log y más operación.
- Decisión del escenario: la incremental usa la configuración base (cursor por marca temporal, comparación estricta, sin detección de eliminaciones) para mostrar su límite más conocido; otras configuraciones corrigen esa divergencia a cambio de más mecanismo (capítulos 4 y 9).
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q1-1`, `q1-2`, `q1-3`

### Capítulo 2 · Cambios operacionales

**Objetivo:** Identificar en el origen el efecto confirmado de INSERT, UPDATE y DELETE, y de una transacción con dos sentencias, distinguiendo lo escrito en el log de lo confirmado.

**Pregunta guía:** ¿Cuándo cambia la tabla confirmada: al ejecutar la sentencia o al terminar la transacción?

**Vistas:** Diagrama · Transacciones (abre en «Diagrama»)

**Variantes:**

- `base` · Base: cuatro transacciones confirmadas: Muestra INSERT, UPDATE, DELETE y una transacción con dos sentencias (C104) cuyo efecto aparece de una sola vez.
- `aborted` · Con A201: una transacción abortada: Añade A201, que modifica T007 y termina en ROLLBACK: sus sentencias quedan en el log, pero el estado confirmado no cambia.

**Guion sugerido**

- Avance sentencia por sentencia: la tabla confirmada del origen no cambia hasta el COMMIT.
- Detenga la reproducción dentro de C104 (tras el UPDATE y antes del COMMIT) y pregunte cuál es hoy el valor confirmado de T001.
- Cambie a la variante con A201 y compare el log con la tabla: hay sentencias en el log que no cambiaron nada.
- En la vista Transacciones compare el efecto neto de cada transacción con el total confirmado.

**Conclusión del capítulo:** Las 4 transacciones confirmadas llevan el total confirmado de 280.000 a 290.000 COP (4 → 5 filas); el cambio de cada una es C101 +20.000, C102 +15.000, C103 −75.000, C104 +50.000. Una sentencia no es visible hasta el COMMIT: las dos sentencias de C104 se hacen visibles juntas, en el mismo paso.

**Limitaciones**

- Principio general: en un motor real el desenlace de una transacción se registra en el log con un registro propio y la visibilidad depende del nivel de aislamiento; aquí se modela solo lectura confirmada (read committed).
- Decisión del escenario: BEGIN se muestra como un registro del log por claridad; en PostgreSQL el WAL no tiene un registro BEGIN propio (lo emite el plugin de salida). Las sentencias de transacciones abortadas sí aparecen en el log, seguidas de ROLLBACK.
- La carga completa solo se usa aquí para leer el estado confirmado al final; el capítulo trata del origen, no de las estrategias.
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q2-1`, `q2-2`, `q2-3`

### Capítulo 3 · Full Load

**Estado:** en preparación.

**Objetivo:** Predecir el destino con reemplazo atómico, append de snapshot y fallo a mitad de carga

### Capítulo 4 · Incremental Load

**Estado:** en preparación.

**Objetivo:** Explicar qué filas lee una consulta con watermark y por qué se pierden o repiten

### Capítulo 5 · Mecanismos de CDC

**Estado:** en preparación.

**Objetivo:** Comparar polling, triggers con tabla de cambios y lectura del log ante un DELETE y un ROLLBACK

**Prerrequisito:** Capítulo 4 (Incremental Load)

### Capítulo 6 · Transaction Log

**Estado:** en preparación.

**Objetivo:** Relacionar posiciones, operaciones y transacciones; distinguir operación de transacción confirmada

**Prerrequisito:** Capítulo 2 (Cambios operacionales)

### Capítulo 7 · Snapshot inicial

**Estado:** en preparación.

**Objetivo:** Determinar si una transición snapshot→log deja huecos o duplicados efectivos

**Prerrequisito:** Capítulo 6 (Transaction Log)

### Capítulo 8 · Eventos de cambio

**Estado:** en preparación.

**Objetivo:** Leer before/after, operación, identidades y versión de un evento

**Prerrequisito:** Capítulo 6 (Transaction Log)

### Capítulo 9 · Eliminaciones

**Estado:** en preparación.

**Objetivo:** Comparar DELETE físico, borrado lógico y tombstone en polling y CDC

**Prerrequisito:** Capítulos 4 y 8

### Capítulo 10 · Ordenamiento

**Estado:** en preparación.

**Objetivo:** Predecir el destino con reentrega, desorden y versiones en conflicto

**Prerrequisito:** Capítulo 8 (Eventos de cambio)

### Capítulo 11 · Checkpoints e idempotencia

**Estado:** en preparación.

**Objetivo:** Explicar por qué un offset confirmado no garantiza un efecto único

**Prerrequisito:** Capítulo 10; simulador Medallion (idempotencia por lote)

### Capítulo 12 · Atomicidad

**Estado:** en preparación.

**Objetivo:** Detectar un estado intermedio inconsistente del destino

**Prerrequisito:** Capítulo 6 (Transaction Log)

### Capítulo 13 · Evolución de esquemas

**Estado:** en preparación.

**Objetivo:** Predecir el efecto de cada cambio de esquema en consumidores tolerante, estricto e ingenuos

**Prerrequisito:** Capítulo 8 (Eventos de cambio)

### Capítulo 14 · Retención y recuperación

**Estado:** en preparación.

**Objetivo:** Distinguir retraso recuperable de pérdida de la ventana; ejecutar la recuperación

**Prerrequisito:** Capítulo 11 (Checkpoints e idempotencia)

### Capítulo 15 · Reconciliación y gobernanza

**Estado:** en preparación.

**Objetivo:** Clasificar divergencias por clave y asignar responsabilidad y acción

**Prerrequisito:** Capítulos 1 a 14; simulador Medallion (gobernanza)

### Capítulo 16 · Laboratorio experimental

**Estado:** en preparación.

**Objetivo:** Formular una hipótesis, configurar y contrastarla con métricas y reconciliación

**Prerrequisito:** Capítulos 1 a 15
