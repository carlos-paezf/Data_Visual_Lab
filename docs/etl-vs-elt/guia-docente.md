# ETL vs. ELT: guía docente

Para quien va a usar el simulador en clase, sin leer el código. Los datos están en [escenarios](escenarios.md),
las reglas en [reglas](reglas.md) y el banco de preguntas en [preguntas](preguntas.md).

## Qué muestra

Los mismos registros recorren dos tuberías, ETL arriba y ELT abajo, con las mismas reglas. Cada paso de la
reproducción es una operación. El resultado publicado es el mismo en las dos; cambia dónde se ejecuta cada
operación y qué se conserva. Debajo del diagrama hay una vista de detalle que cada capítulo elige y que se puede
cambiar con las pestañas: Operación, Tablas, Registro, JOIN, Agregación, Carga, Linaje, Cuarentena, Zonas, Capas,
Costos y Fuentes. El capítulo 3 solo ofrece la vista Extracción. El simulador no tiene reloj: el número de pasos
no mide tiempo ni rendimiento.

## Los 16 capítulos

Definidos en `src/simulations/etl-vs-elt/content/chapters.ts`. El objetivo es el que aparece en la cabecera;
«Vista» es la que el capítulo abre y, entre paréntesis, el paso en el que queda situada la reproducción.

| N.º | Título | Objetivo | Vista (paso inicial) | Variantes |
|---|---|---|---|---|
| 1 | Introducción a ETL y ELT | Señalar en qué paso carga cada estrategia y comprobar que el resultado es el mismo | Operación (inicio) | — (escenario de tres registros) |
| 2 | Fuentes heterogéneas | Enumerar las diferencias de estructura, nombres y formatos entre las fuentes | Fuentes (inicio) | — |
| 3 | Extracción completa e incremental | Predecir qué cambios de la fuente deja de ver cada estrategia de extracción | Extracción (4 pasos propios) | Carga completa · Incremental por marca temporal · CDC |
| 4 | Staging y datos crudos | Localizar los datos originales en cada momento y en cada variante | Zonas (inicio) | Staging temporal y Raw conservada · Staging persistente · Sin staging · ELT que purga Raw |
| 5 | Validación de esquemas y tipos | Comparar el efecto de rechazar, adaptar o aceptar un cambio de esquema | Tablas (estandarizar) | Sin cambio · Columna renombrada (rechazar, adaptar, aceptar) · Tipo cambiado (rechazar, adaptar) |
| 6 | Limpieza y normalización | Distinguir un cambio de formato, una conversión de tipo y un cambio de contenido | Registro (convertir importe) | — |
| 7 | Valores nulos y duplicados | Explicar cómo cambia el indicador con cada política de nulos y de duplicados | Cuarentena (campos obligatorios) | Escenario base · Valor nulo (cuarentena, imputar 0, excluir) · Duplicado contradictorio (cuarentena, prevalece el último) |
| 8 | Integración y enriquecimiento | Predecir cuántas filas produce cada tipo de JOIN y qué ocurre con el indicador | JOIN (integridad referencial) | Validación previa · INNER sin validar · LEFT sin validar · Catálogo duplicado (con y sin validación) |
| 9 | Agregaciones y reglas de negocio | Rastrear un total hasta los registros que lo componen | Agregación (carga) | Con controles · Sin controles |
| 10 | Carga, persistencia e idempotencia | Predecir el contenido del destino tras una segunda ejecución con cada estrategia | Carga (validar la salida) | MERGE · APPEND · OVERWRITE · INSERT, siempre con dos ejecuciones |
| 11 | Transformación dentro del destino | Describir qué contiene cada capa del destino y qué instrucción la produce | Capas (staging o Raw) | — |
| 12 | Linaje, cuarentena y auditoría | Reconstruir la procedencia de un indicador hasta sus fuentes, reglas y versiones | Linaje (final) | Regla de ciudades v1 · v2 |
| 13 | Rendimiento, costos y escalabilidad | Identificar qué parámetro invierte la comparación de costos entre ETL y ELT | Costos (final) | Por defecto · Cómputo del destino caro · Reglas cambiantes · Reglas estables · ETL sin staging · ETL con staging persistente |
| 14 | Seguridad, privacidad y gobernanza | Decidir qué control evita exponer un dato personal en cada arquitectura | Zonas (staging o Raw) | Enmascarar · Sin control · No cargar el dato · Sin control con staging persistente |
| 15 | Fallos, recuperación y reprocesamiento | Explicar qué queda escrito tras un fallo y cuándo es seguro reintentar | Carga (validar la salida) | Carga sin transacción con reintento (MERGE, APPEND) · Carga con transacción · Carga parcial sin reintento · Error de transformación · Pérdida de conexión · Archivo incompleto |
| 16 | Laboratorio experimental | Formular una hipótesis sobre un escenario propio y contrastarla con el resultado | Operación (inicio) | — (escenario generado) |

Cifras que conviene tener a mano, todas calculadas por el motor. El escenario base publica 4 filas, $280.000.

| Capítulo y variante | Resultado al final |
|---|---|
| 5 · Columna renombrada | Rechazar o aceptar: 2 filas, $150.000. Adaptar: 4 filas, $280.000 |
| 5 · Tipo cambiado | Rechazar: 2 filas, $130.000 |
| 7 · Valor nulo, imputar 0 | 5 filas, $280.000, promedio $56.000 |
| 7 · Duplicado contradictorio | Cuarentena: 3 filas, $180.000. Prevalece el último: 4 filas, $300.000 |
| 8 · INNER y LEFT sin validar | INNER: 4 filas, $280.000 y R07 descartado. LEFT: 5 filas, $360.000, con un grupo «(sin ciudad)» de $80.000 |
| 8 · Catálogo duplicado | Con validación: 2 filas, $105.000. Sin validación: 7 filas, $535.000 |
| 9 · Sin controles | 6 filas, $410.000 |
| 10 · APPEND, INSERT | APPEND: 8 filas, $560.000, promedio $70.000. INSERT: error y 4 filas |
| 13 · Costos (ETL frente a ELT) | Destino caro: 131.250 y 291.750 uc. Reglas cambiantes: 816.375 y 598.875 uc |
| 15 · Carga sin transacción | Tras el fallo: 2 filas, $150.000. Reintento con APPEND: 6 filas, $430.000 |

## Los cuatro modos

| Modo | Para qué | Qué cambia en este módulo |
|---|---|---|
| Presentación | Proyectar | Tipografía ampliada; sin panel del docente |
| Exploración | Navegar e inspeccionar | Todas las vistas, código, historial e inspector. El panel del docente se abre en solo lectura |
| Laboratorio | Experimentar | Además: opciones del pipeline, incidentes, parámetros de costo, generador del capítulo 16 y acciones sobre la cuarentena (corregir, mantener, excluir, excepción documentada) |
| Evaluación | Preguntar sin dar la respuesta | Se ocultan el objetivo, la explicación, los nombres de las variantes («Variante A», «Variante B»…), los veredictos, las clasificaciones, los valores esperados y los remedios, hasta que el docente autoriza las respuestas |

El modo Evaluación es un control pedagógico de aula, no una medida de seguridad.

## Atajos de teclado

| Tecla | Acción |
|---|---|
| Espacio | Reproducir o pausar |
| ← / → | Operación anterior / siguiente |
| R | Volver al inicio |
| F | Pantalla completa |
| C | Mostrar u ocultar el panel lateral (código, explicación, historial) |
| M | Mostrar u ocultar las métricas |
| D | Panel del docente (solo en Exploración y Laboratorio) |
| P | Alternar entre Presentación y Exploración (no saca de una Evaluación) |
| Esc | Cierra el inspector o la pregunta; en pantallas compactas, los paneles de uno en uno |

## Panel del docente

Cuatro secciones. Las dos primeras solo se pueden editar en modo Laboratorio.

- **Escenario**: decisiones de diseño (staging, cambio de esquema, importe nulo, duplicado contradictorio,
  integración, estrategia de carga, dato personal, conservar Raw, resolver duplicados, validación de salida),
  segunda ejecución, fallo simulado y versión de la regla de ciudades. En el capítulo 16, además, los parámetros
  del generador, un campo de hipótesis y el resultado final. Botón «Restablecer el capítulo» y los últimos
  cambios registrados. Los campos numéricos se aplican al salir del campo o con Intro.
- **Incidentes**: quince botones, cada uno con causa, componente afectado, impacto, qué se observa y mitigación.
- **Preguntas**: las del capítulo, con la respuesta plegada y un botón para proyectar cada una.
- **Notas**: guion sugerido del capítulo y lista de atajos.

Cada cambio vuelve a ejecutar las dos tuberías y conserva la posición. Cambiar de capítulo o de variante descarta
las opciones modificadas y las correcciones; cambiar de capítulo retira también los incidentes y la bitácora.

## Incidentes en clase

1. Pase a modo Laboratorio y abra el panel del docente (D), sección Incidentes.
2. Pida una predicción antes de inyectar: qué registro se verá afectado y en qué paso.
3. Inyecte un solo incidente y avance hasta el paso que la ficha indica. El efecto es el mismo en las dos
   tuberías. Se pueden combinar, pero la lectura es más clara de uno en uno.
4. Abra la vista Cuarentena o el inspector del registro para leer la regla, el valor encontrado y el remedio.
   Retire el incidente pulsándolo de nuevo antes de pasar al siguiente.

Muchas variantes ya llevan su incidente: en los capítulos 5, 7, 8, 12 y 15 basta con elegir la variante y no hace
falta el modo Laboratorio. El efecto de cada incidente está en [escenarios](escenarios.md#incidentes-incident_ids).

## Sesión de 50 minutos

| Min | Capítulo | Qué hacer |
|---|---|---|
| 0–8 | 1 | Preguntar si ETL y ELT publicarán lo mismo. Reproducir; detenerse en el paso 2 y en el 13 |
| 8–15 | 4 | ¿Dónde están ahora los ocho originales? Recorrer las cuatro variantes en el último paso |
| 15–25 | 7 | Variantes de valor nulo: explicar por qué el promedio pasa de $70.000 a $56.000 con el mismo total |
| 25–35 | 8 | Predecir las filas de INNER y LEFT; mostrar el catálogo duplicado con y sin validación |
| 35–43 | 10 | Predecir el destino tras la segunda ejecución con APPEND, OVERWRITE e INSERT |
| 43–48 | 12 | Seguir los $175.000 de Bogotá hasta R01, R04 y K01 |
| 48–50 | — | Cierre: proyectar una pregunta del capítulo 1 o del 13 |

## Errores conceptuales frecuentes

Cada guion (`content/notes.ts`) cierra con la idea que debe quedar; leídas al revés, son estos errores:

| Error frecuente | Lo que muestra el simulador | Cap. |
|---|---|---|
| ETL y ELT aplican reglas distintas o dan resultados distintos | Mismas reglas y mismo resultado; cambia dónde y cuándo se transforma | 1 |
| Integrar es unir archivos | Hace falta un esquema canónico acordado | 2 |
| Una carga incremental equivale a una completa | Por marca temporal no ve borrados ni cambios confirmados tarde | 3 |
| ETL no guarda datos crudos y ELT siempre los guarda | Conservarlos es una decisión de diseño, no una propiedad de la sigla | 4 |
| Aceptar un cambio de esquema es la opción flexible | Traslada el problema aguas abajo y oculta su causa | 5 |
| Limpiar es corregir el dato | Cambia la representación; el original se conserva | 6 |
| Imputar o elegir una versión es un detalle técnico | Son decisiones de negocio y cambian el indicador | 7 |
| INNER JOIN es el JOIN seguro | Oculta registros sin pareja; una clave repetida multiplica filas | 8 |
| Un total razonable es correcto | Solo es defendible si se descompone en sus registros | 9 |
| Reejecutar un pipeline es inofensivo | La idempotencia depende de la estrategia de carga y de la clave | 10 |
| ELT no tiene etapas | El destino es almacén y motor; las etapas existen como capas | 11 |
| El linaje es el diagrama del pipeline | Un indicador se defiende con registros, reglas y versiones | 12 |
| Una de las dos es siempre más barata | El costo depende de los parámetros | 13 |
| ETL protege los datos personales por diseño | La exposición la decide el control en la ingestión | 14 |
| Reintentar es siempre seguro | Lo hacen seguro la atomicidad y la idempotencia | 15 |
| Una preferencia basta para elegir arquitectura | Se justifica con evidencia del escenario | 16 |
