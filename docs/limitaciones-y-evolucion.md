# Limitaciones y evolución

Actualizado al cierre de la Fase 2. Los identificadores entre paréntesis remiten a
[registro-hallazgos-fase-2.md](registro-hallazgos-fase-2.md).

## Limitaciones del modelo

- **Es una simulación educativa, no un sistema real.** Los tiempos de proceso son parámetros; no miden ningún motor
  (Spark, Flink, Kafka) ni reproducen sus protocolos. Los valores absolutos son ilustrativos.
- **Costos por arquitectura distintos y declarados**: Batch y Microbatch 0,15 s por registro (mismo costo desde la
  Fase 2.1, DE-04); Streaming 0,5 s por evento. Batch y Microbatch difieren en el intervalo y en el costo fijo por
  ejecución (0,35 s y 0,10 s). Son parámetros del escenario, no mediciones de ningún motor.
- **Descomposición de la latencia en lotes**: el «proceso» de un registro es la ejecución completa de su lote; no se
  separa la espera dentro del lote del servicio propio del registro (DE-06). Es una simplificación aceptada y
  declarada en la interfaz: nota bajo la tabla de métricas y descripción emergente de «Espera prom.» y «Proc. prom.».
- **Watermark**: mínimo entre las particiones que ya entregaron datos. Una partición que aún no entregó nada no retiene
  el watermark, y no hay detección de fuentes inactivas.
- **Ventanas de sesión**: un evento a distancia igual al gap extiende la sesión (límite inclusivo). Es una convención
  de esta plataforma; cada motor define la suya (DE-10).
- **Rebalanceo**: modelo educativo simplificado (reasignación tras un retardo fijo). No hay coordinador, generaciones
  ni asignación incremental.
- **Exactly-once**: escritura en preparación confirmada junto con el offset. No se representan el protocolo de dos
  fases ni los coordinadores de transacciones. Vale para el destino y para las ventanas; no para efectos externos.
- **At-most-once**: asocia confirmación temprana del offset con ausencia de reintentos de escritura; en sistemas reales
  son ajustes independientes.
- **Contrapresión**: frena al productor a nivel de buffer; no se modela su propagación entre varias etapas. La fuente
  es de lazo abierto: la tasa de generación no cambia, la espera se traslada aguas arriba.
- **Buffer acotado tras un fallo**: la reentrega de un evento puede dejar el buffer momentáneamente por encima de su
  límite (hasta +3 observado en pruebas aleatorias) (DS-05).
- **Incidentes de un solo disparo**: dos «Pérdida de un evento» o «Reintento de publicación» inyectados antes del
  siguiente evento producen un solo efecto.
- **Saturación**: se detecta comparando la tasa de llegada de los últimos 4 s con la capacidad nominal y exigiendo
  trabajo sin atender; es un indicador, no una prueba formal de estabilidad.

## Limitaciones de la interfaz

- **Legibilidad a baja resolución** (UX-01, UX-06): con el panel de métricas abierto, las etiquetas pequeñas del
  diagrama miden ≈ 3 px a 1280×720 y ≈ 3,7 px a 1366×768; a 1920×1080, 7–8 px. El control de tipografía no escala el
  texto del diagrama. La aplicación es utilizable en esas resoluciones, pero el diagrama solo es legible desde el aula a
  partir de 1920×1080. Corregirlo exige rediseñar el diagrama (carriles apilables o vista de un carril).
- **4K** (UX-07): el diagrama escala; tablas, ejes y barra inferior conservan su tamaño en píxeles (≈ 10–11 px).
- **Zoom alto o ventanas muy pequeñas** (UX-02): por debajo de 540 px de alto o 760 px de ancho el documento se
  desplaza y el escenario conserva 320 px de alto; no se verificó con el zoom real del navegador.
- **Paquetes del diagrama** (UX-11): no están en el orden de tabulación; el inspector de un evento se abre con ratón.
  Alternativa por teclado: historial de operaciones y resumen textual del estado.
- **Niveles de profundidad** (PED-06): filtran qué filas de la explicación se muestran, pero no simplifican su
  redacción.
- **Botones solo con icono** por debajo de 1500 px de ancho; el nombre queda en la descripción emergente (UX-10).
- **Estructura para lectores de pantalla** (UX-12): las pestañas no enlazan su panel con `aria-labelledby` y no hay
  enlace de salto a los controles.
- **Objetivos pequeños** (UX-14): divisores de 5 px y pestañas de gráfica de 21 px de alto.

## Limitaciones del modo evaluación

- Es un **control de aula, no una medida de seguridad**: respuestas y casos viajan en texto plano en el paquete y el
  código del docente está en memoria del navegador.
- **No registra respuestas** de estudiantes (PED-04).
- Recargar mantiene el modo y la protección (huella del código en `sessionStorage`, no criptográfica); cerrar la
  pestaña o abrir otra la elimina.
- El historial de operaciones y las anotaciones del código siguen visibles (son evidencia observable).

## Limitaciones de rendimiento

- **Tope: 3 000 eventos.** 10 000 se midieron y no se ofrecen. Por encima no hay medición.
- Las cifras de fotogramas son de **Chromium**. En desarrollo varían con la carga del equipo (un revisor obtuvo 43–53
  fps donde el implementador midió 56–57); en la compilación de producción ambos midieron ≈ 60 fps (FP-01).
- **Arrastrar la línea de tiempo hacia atrás** con 3 000 eventos pierde fotogramas (máximo 68 ms) (FP-02).
- **Recalcular** con 3 000 eventos es una tarea síncrona de 50–105 ms por cambio (FP-06).
- Sigue habiendo trabajo proporcional al volumen en cada fotograma (métricas calculadas dos veces, gráficas); cabe en
  el fotograma hasta el tope (FP-03).

## Entornos no verificados

- **Firefox y WebKit**: no instalados en Playwright; no se ejecutó ninguna prueba en ellos.
- **axe-core**: no instalado; la accesibilidad automatizada usa comprobaciones propias (`e2e/a11y.spec.ts`).
- **Lectores de pantalla reales** (NVDA, JAWS, VoiceOver), alto contraste de Windows, daltonismo, pantalla 4K física,
  proyector de aula y equipos de gama baja: sin comprobación.

## Deuda de arquitectura

Ver la tabla «Deuda conocida» de [arquitectura.md](arquitectura.md): hoja de estilos global, clave de almacenamiento
sin identificador de módulo, `Prio` en el núcleo compartido.

## Recomendaciones de evolución

1. Rediseñar el diagrama para resoluciones bajas y escalar su texto con el control de tipografía.
2. Partir la hoja de estilos (base + módulo) antes de añadir el segundo simulador.
3. Redacción específica por nivel de profundidad.
4. Registro local de predicciones en el modo evaluación.
5. Ejecutar la suite en Firefox y WebKit e incorporar axe-core.
6. Compartir el cálculo de métricas por cursor y limitar los saltos del arrastre a uno por fotograma.
7. Vista de docente en segunda ventana (`BroadcastChannel`).
8. Exportar e importar escenarios del laboratorio y la traza.
9. Nuevos simuladores del catálogo, siguiendo [simulation-development-standard.md](simulation-development-standard.md).
