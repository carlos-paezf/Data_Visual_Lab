# Limitaciones y evolución

## Limitaciones técnicas

- **Es una simulación, no un sistema real.** Los tiempos de proceso son parámetros del modelo; no miden ningún motor (Spark, Flink, Kafka). Los valores absolutos de latencia y throughput son ilustrativos.
- **Costos de Batch simplificados**: arranque fijo + tiempo por registro + commit. En los escenarios predefinidos Batch tiene menor costo por registro (0,15 s) que Streaming (0,5 s); es una elección del escenario. No se modelan planificación de recursos, *shuffle* ni E/S real.
- **Ventanas alimentadas desde la fuente**: no reflejan pérdidas, descartes ni el retraso por backlog del pipeline de Streaming; en *processing time* usan la hora de llegada al broker.
- **Incidentes de un solo disparo**: dos incidentes *Pérdida de un evento* o *Reintento de publicación* inyectados antes del siguiente evento producen un solo efecto.
- **Fuente de lazo abierto**: con buffer acotado el productor retiene eventos, pero la tasa de generación no cambia; la espera se traslada al origen y la latencia de extremo a extremo es la misma.
- **At-most-once** asocia la confirmación temprana del consumidor con un productor que no espera confirmación; en sistemas reales son ajustes independientes.
- **Ventanas de sesión**: una sesión se extiende mientras lleguen eventos dentro del gap, pero dos sesiones no se fusionan si un evento fuera de orden las une.
- **Sin rebalanceo de consumidores**: la asignación partición → consumidor es fija; el reinicio de un consumidor no reasigna particiones.
- **Watermark único y global**: no hay watermarks por partición ni detección de fuentes inactivas.
- **Exactly-once** se modela como escritura en preparación confirmada junto con el offset; no se representa el protocolo de dos fases ni los coordinadores de transacciones.
- **Backpressure** frena al productor a nivel de buffer; no se modela propagación entre varias etapas.
- **Velocidad nominal**: en los escenarios guiados la reproducción se detiene brevemente en operaciones simultáneas para que puedan leerse; el reloj simulado avanza más lento que la velocidad indicada. Los escenarios de carga generada avanzan a velocidad nominal.
- **Escala**: máximo 1500 eventos por simulación; por encima de 150 eventos se muestra una vista agregada sin paquetes individuales.
- **Panel del docente en la misma ventana**: no hay vista separada para una segunda pantalla. El modo presentación lo oculta.
- **Resolución**: diseñada para 1920×1080; en pantallas menores funciona pero con menos holgura.
- **Navegadores**: probada en Chromium. Requiere un navegador moderno con `structuredClone`.
- **Persistencia**: solo preferencias de presentación en `localStorage`; no se guardan escenarios personalizados ni respuestas de estudiantes.
- **Idioma**: solo español.

## Recomendaciones de evolución

1. **Vista de docente en segunda ventana** sincronizada mediante `BroadcastChannel`.
2. **Exportar e importar escenarios** del laboratorio como JSON para compartirlos con estudiantes.
3. **Fusión de sesiones y watermarks por partición** para tratar casos avanzados de event time.
4. **Rebalanceo de consumidores** y particiones calientes (sesgo de claves).
5. **Arquitecturas Lambda y Kappa** como capítulos adicionales reutilizando el motor.
6. **Exportar la traza** (CSV/JSON) para analizarla en un cuaderno como ejercicio de la asignatura.
7. **Modo evaluación**: registrar las predicciones de los estudiantes antes de revelar la respuesta.
8. **Nuevas simulaciones** del laboratorio (CDC, calidad de datos, linaje) como carpetas hermanas en `src/simulations/`.
9. **Accesibilidad**: tema de alto contraste y narración alternativa de la animación para lectores de pantalla.
10. **Prueba en Firefox y Safari** dentro de la suite de Playwright.
