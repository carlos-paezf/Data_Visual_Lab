# Guía del docente

Simulación «Batch vs. Stream Processing» de Data Visual Lab.
Las guías de los otros siete simuladores disponibles (los ocho del catálogo tienen guía):

- «ETL vs. ELT»: [etl-vs-elt/guia-docente.md](etl-vs-elt/guia-docente.md).
- «Data Quality & Integrity»: [data-quality/guia-docente.md](data-quality/guia-docente.md).
- «Integración vs. Federación»: [integration-vs-federation/guia-docente.md](integration-vs-federation/guia-docente.md).
  Se genera desde el código, junto con el [banco de preguntas](integration-vs-federation/preguntas.md).
- «Arquitectura Medallion»: [medallion/guia-docente.md](medallion/guia-docente.md), con su
  [banco de preguntas](medallion/preguntas.md) (63 preguntas) y la [secuencia de cinco sesiones](medallion/cobertura-academica.md).
  La guía por capítulo y el banco de preguntas se generan desde el código y `tests/medallion-docs.test.ts` los mantiene al día (F7-G02, DOC-10). Ver también la [guía general](medallion/guia-general.md).
- «Carga completa, carga incremental y CDC»: [change-data-capture/guia-docente.md](change-data-capture/guia-docente.md), con su [banco de preguntas](change-data-capture/preguntas.md).
- «Data Warehouse vs. Data Lake vs. Lakehouse»: [warehouse-lake-lakehouse/guia-docente.md](warehouse-lake-lakehouse/guia-docente.md), con su [banco de preguntas](warehouse-lake-lakehouse/banco-preguntas.md).
- «Data Lineage»: [data-lineage/guia-docente.md](data-lineage/guia-docente.md), con su [banco de preguntas](data-lineage/banco-preguntas.md). No ofrece el modo «laboratorio» (es su capítulo 16).
- «Data Governance» (Fase 10, en el código y aún sin publicar en Pages): [data-governance/guia-docente.md](data-governance/guia-docente.md), con su [banco de preguntas](data-governance/banco-preguntas.md) y sus [incidentes](data-governance/incidentes.md). Tampoco ofrece el modo «laboratorio» (es su capítulo 16). Sus políticas y datos son ficticios.

Común a los ocho publicados (y a Data Governance): la preferencia de **movimiento** (automática, sin animación o con animación) está en los controles
de visualización. La automática sigue la configuración del sistema operativo, y ninguna cambia cifras ni resultados.

## Antes de la clase

1. `npm run dev` y abrir http://localhost:5173 (o servir la carpeta `dist/` tras `npm run build`). La pantalla inicial
   es la biblioteca; abra «Batch vs. Stream Processing».
2. Pantalla completa con `F`. El diagrama se adapta a la ventana: desde **1280×720** los rótulos principales miden al
   menos 14 px. Por debajo de 1900×1000 la maquetación es compacta: el diagrama ocupa el escenario y el código, las
   métricas y el panel del docente se abren **de uno en uno, bajo demanda**, como superposiciones (se cierran con
   `Esc`). A partir de 1920×1080 los paneles se muestran acoplados.
3. Elija el modo de uso y el nivel de profundidad (abajo).
4. El botón **Glosario** (cabecera) muestra cada término en español con su nombre técnico en inglés.

## Modos de uso

El modo se elige en la barra inferior. Cambiar de modo **conserva** el capítulo, el instante y los resultados.

| Modo | Para qué | Qué permite | Qué oculta o bloquea |
|---|---|---|---|
| **Presentación** | Proyectar | Reproducción, pasos, variantes | Panel del docente; tipografía mayor |
| **Exploración** (por defecto) | Explicar y preguntar | Todo lo anterior + panel del docente con preguntas y notas | Edición de parámetros e incidentes |
| **Laboratorio** | Experimentar | Parámetros editables e incidentes inyectables | — |
| **Evaluación** | Evaluación formativa | Reproducción, diagrama, código, métricas, preguntas sin respuesta | Respuestas, explicaciones, lectura del resultado, objetivo, notas del glosario, nombres de variantes, referencias de casos |

Las instrucciones «cambie… en Parámetros» o «inyecte…» de esta guía y de las notas de los capítulos requieren el modo
**Laboratorio**.

### Niveles de profundidad (`1`–`4`)

| Nivel | Nombre | Qué añade la explicación |
|---|---|---|
| 1 | Conceptual | Qué ocurre, por qué y qué ocurrirá |
| 2 | Arquitectónico | Componente que interviene y contraste con la otra arquitectura |
| 3 | Operacional | Datos afectados |
| 4 | Implementación | Abre además código y métricas |

El contenido avanzado no desaparece: se muestra al subir de nivel. Limitación conocida: el nivel filtra qué filas se
ven, pero la redacción de cada fila es la misma en todos los niveles (algunas frases del nivel 1 ya mencionan
particiones u offsets).

### Modalidades de reproducción

- **Pedagógica** (escenarios con pocos eventos): la reproducción se detiene brevemente entre operaciones que ocurren en
  el mismo instante para poder leerlas. La velocidad elegida es *nominal*; la barra muestra la velocidad *efectiva*.
- **Temporal**: el tiempo simulado avanza proporcional al tiempo real, sin pausas. Es la única disponible con carga
  generada.

La velocidad nunca altera la lógica ni las métricas.

## Durante la clase

- `Espacio` reproduce o pausa (si hay un botón enfocado, lo activa); `←` `→` avanzan operación por operación. Cada paso
  resalta la línea de código y actualiza la explicación.
- La explicación incluye una tarjeta de **narrativa**: antes y después, condición evaluada, condición pendiente o
  consecuencias de un fallo.
- Clic en un paquete abre el **inspector**; clic en un componente abre su detalle.
  Con teclado: `Tab` hasta una ficha del diagrama, flechas para recorrerlas e `Intro` para abrir el inspector.
- `M` muestra métricas y gráficas; `C` oculta el código. Los paneles se redimensionan arrastrando el divisor o con las
  flechas del teclado.
- `D` abre el panel del docente. `P` alterna presentación y exploración.
- En modo guiado (`G`) la reproducción se detiene en cada pregunta, y «¿Qué ocurrirá a continuación?» no se muestra
  mientras quede una pregunta de predicción pendiente en el capítulo.
- `R` reinicia el capítulo y retira los incidentes inyectados.

### Lectura del resultado

Pestaña del panel lateral (no disponible en evaluación). Todas sus frases se calculan desde las métricas del instante
actual; ninguna está escrita a mano. Para leerla:

- **Vale solo para la configuración mostrada**, que se enumera arriba (capacidades y costos de cada arquitectura).
- Informa latencia **media y máxima**. Si ordenan distinto, lo dice: la media describe el caso típico y la máxima el
  peor caso.
- Mientras haya eventos antiguos sin publicar, la latencia es **provisional** y no se declara cuál es menor.
- El **throughput efectivo** (completados ÷ tiempo desde la primera llegada hasta la última publicación) solo se
  compara cuando todas las arquitecturas completaron lo mismo y alguna estuvo limitada por su capacidad. Si no, la
  lectura indica que el throughput lo fijó la fuente.
- En Batch y Microbatch, el «proceso» de un registro es la ejecución completa de su lote.

## Capítulos

| # | Capítulo | Idea central | Pregunta formativa |
|---|---|---|---|
| 1 | Introducción conceptual | Misma fuente y misma lógica; cambia *cuándo* se ejecuta | ¿En qué se diferencian realmente? |
| 2 | Llegada de eventos | Batch almacena; Streaming procesa cada evento cuando está disponible | ¿Por qué el dashboard de Batch sigue en cero? |
| 3 | Acumulación de registros | Los datos existen pero aún no son información | ¿Qué ocurrirá en t = 5 s? |
| 4 | Ejecución del primer lote | Disparo, lectura, proceso y publicación atómica | ¿Cuándo quedó disponible el resultado y cuál fue la latencia de E01? |
| 5 | Segundo ciclo | Ambos convergen en $400.000 por caminos distintos | ¿Qué mostrará Batch al terminar B2? |
| 6 | Latencia y throughput | El resultado depende de la relación entre carga y capacidad | ¿Qué arquitectura presenta mayor latencia? |
| 7 | Microbatch | Lotes pequeños y frecuentes; su latencia depende de la alineación con el disparo | ¿Un intervalo de 100 ms lo convierte en streaming? |
| 8 | Arquitecturas bajo presión | Backlog, consumer lag, contrapresión, descarte | ¿Qué ocurre si la llegada supera la capacidad? |
| 9 | Ventanas temporales | Tumbling, sliding y session sobre un flujo no acotado | ¿En cuántas ventanas sliding cae cada venta? |
| 10 | Event Time vs. Processing Time | Watermark, fuera de orden, tardíos y allowed lateness | ¿Qué hacer con E08? ¿Cuál cifra es la oficial ante un auditor? |
| 11 | Tolerancia a fallos | At-most / at-least / exactly-once e idempotencia | ¿Cómo evitar contar E03 dos veces? ¿Basta el broker para exactly-once? |
| 12 | Aplicaciones empresariales | Ocho casos para decidir con criterios | El gerente pide la liquidación diaria «en tiempo real»: ¿qué proponer? |
| 13 | Laboratorio experimental | Todos los parámetros editables | ¿Qué cambio único devuelve la latencia por debajo de 1 s? |

Los capítulos 1–5 forman una sola secuencia continua (0–12 s).

### Variantes: la comparación es neutral

Los capítulos 6, 7, 8 y 11 tienen un selector de variante (en los capítulos 9 y 10 el tipo de ventana y la política de tardíos se cambian como parámetros, en modo Laboratorio). Cada variante declara qué cambia
respecto de la anterior, en su texto y en la lectura del resultado. Casi todas conservan **la misma entrada**; las
excepciones cambian precisamente la entrada y lo dicen: «Carga sostenida» (capítulo 6), «Llegadas desfasadas»
(capítulo 7) y «Recuperación progresiva» (capítulo 8).

| Capítulo | Qué muestran las variantes |
|---|---|
| 6 | Escenario base (Streaming con menor latencia), carga sostenida (Streaming saturado: Batch termina antes), Batch saturado, ambas saturadas |
| 7 | Llegadas alineadas con el disparo (Microbatch con menor latencia), desfasadas (Streaming con menor latencia), costos iguales |
| 8 | Productor sin regulación, productor regulado (contrapresión), buffer limitado con descarte, recuperación progresiva, escalar a 3 consumidores |
| 11 | At-least-once, + idempotencia, at-most-once (cambia también el instante del fallo: está declarado), exactly-once, rebalanceo con 2 consumidores |

Guion recomendado por variante: **predecir → observar → explicar**. Pida la predicción antes de cambiar de variante y
contraste con la lectura del resultado.

Costos declarados del modelo: Batch y Microbatch cuestan 0,15 s por registro y Streaming 0,5 s por evento.
Son parámetros del escenario, no propiedades de los paradigmas. Batch y Microbatch difieren solo en el intervalo y en el costo fijo por ejecución
(0,35 s el lote; 0,10 s el microlote): Batch amortiza el costo fijo entre más registros y Microbatch publica antes.
La tabla de métricas declara dos simplificaciones para los lotes: «Proc. prom.» va de la lectura del lote a su
publicación (el arranque del job cuenta como espera) y «Throughput» sube en ráfaga al publicar y vale 0 entre
publicaciones, porque se mide en una ventana de 2 s.

## Evaluación formativa

1. Elija **Evaluación**. Defina un **código** (recomendado): se pedirá para autorizar respuestas y para salir. Sin
   código, salir pide solo una confirmación.
2. Con **Preguntas (n)** proyecte cualquier pregunta del capítulo; se muestra solo el enunciado.
3. Los estudiantes responden por fuera de la aplicación (papel, votación): **la aplicación no registra respuestas**.
4. **Autorizar respuestas** habilita respuestas, explicaciones y objetivo sin salir del modo.

Qué sigue visible durante la evaluación (es evidencia observable, no la respuesta): diagrama, código resaltado,
historial de operaciones con sus notas, métricas y gráficas.

Límites del candado: es un **control de aula, no una medida de seguridad**. Toda la aplicación se ejecuta en el
navegador y las respuestas viajan en el paquete; un estudiante con las herramientas de desarrollo puede leerlas.
Recargar la página mantiene el modo evaluación y su código (se guarda una huella, no el código) mientras la pestaña siga abierta.
Úselo en el equipo del docente o proyectado, no como examen en equipos de estudiantes.

## Secuencia sugerida

Dos sesiones de 90 minutos (una sola sesión no alcanza para las variantes de los capítulos 6 a 8).

| Sesión 1 | Actividad |
|---|---|
| 0–10 | Capítulo 1, nivel 1: el problema de negocio |
| 10–40 | Capítulos 2–5 en modo guiado; predicción antes de cada revelación |
| 40–65 | Capítulo 6: cuatro variantes con predecir → observar → explicar |
| 65–90 | Capítulo 7: tres variantes; cierre con «el resultado depende de las condiciones» |

| Sesión 2 | Actividad |
|---|---|
| 0–25 | Capítulo 8: presión, contrapresión, descarte, escalado |
| 25–50 | Capítulos 9 y 10, nivel 3: ventanas, watermark y tardíos |
| 50–65 | Capítulo 11: garantías con y sin destino idempotente |
| 65–80 | Capítulo 12: discusión de casos |
| 80–90 | Evaluación formativa o taller con el capítulo 13 (modo Laboratorio) |

## Incidentes inyectables (modo Laboratorio)

Se aplican en el instante actual y solo afectan lo que ocurre después.

| Incidente | Qué demuestra |
|---|---|
| Evento duplicado | Deduplicación por clave e idempotencia |
| Estructura inválida / Valor fuera de dominio | Validación, cuarentena y calidad de datos |
| Evento tardío / fuera de orden | Event Time, watermark y política de tardíos |
| Interrupción del procesador | Recuperación y garantías de entrega |
| Saturación de la cola | Buffer acotado: contrapresión o descarte |
| Reducción de capacidad | Crecimiento de latencia y lag |
| Fallo del destino | Reintentos sin pérdida |
| Reintento de publicación | Por qué el destino debe ser idempotente |
| Pérdida de un evento | Costo de at-most-once |
| Reinicio de un consumidor | Rebalanceo y reanudación desde el offset confirmado |

## Conexión con gobernanza de datos

- **Calidad**: reglas de validación con causa explícita de rechazo.
- **Linaje y trazabilidad**: el inspector muestra el recorrido completo de cada registro.
- **Acuerdos de nivel de servicio**: la latencia y la frescura del dato dependen de la relación entre carga, capacidad
  y diseño, no solo del paradigma.
- **Auditoría y reproceso**: Batch reprocesa lotes completos; Streaming depende de offsets, retención e idempotencia.
- **Completitud**: los tardíos obligan a decidir entre publicar pronto o publicar completo.

## Mensajes que conviene dejar claros

- Ninguna arquitectura es mejor en general: la latencia depende de la relación entre tasa de llegada y capacidad; el
  paradigma cambia cuándo se ejecuta la lógica y qué problemas hay que gestionar (estado, tardíos, reentregas).
- Los tiempos de proceso son parámetros del escenario, no propiedades del paradigma.
- «Streaming» no es sinónimo de «tiempo real».
- Baja latencia no implica alto throughput, ni al revés. Media y máxima responden a preguntas distintas.
- Microbatch no es streaming evento a evento, aunque el intervalo sea pequeño.
- La contrapresión no es la cola llena: es el mecanismo que regula a quien envía.
- Exactly-once es una garantía sobre los efectos, de extremo a extremo; no significa que cada mensaje se entregue una
  sola vez.
- Idempotencia no es deduplicación.
- El watermark es una estimación de completitud, no una garantía.
- Lo que se observa es un modelo educativo: no reproduce el protocolo de ningún producto.

## Arquitectura Medallion: diferencias de uso

Los cuatro modos y el candado de Evaluación son los mismos del núcleo compartido. Diferencias frente a esta guía (que describe Batch vs. Stream): Medallion **no tiene modo guiado (`G`) ni niveles de profundidad (`1`–`4`)**;
la reproducción avanza por operaciones del pipeline (`←` `→`) y el capítulo 16 (laboratorio) tiene su propio formulario, que no depende del modo. Modos, atajos, candado, errores frecuentes, ruta de dos horas y guía
por capítulo: [medallion/guia-docente.md](medallion/guia-docente.md).
