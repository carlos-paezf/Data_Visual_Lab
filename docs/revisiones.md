> **Documento histórico de la Fase 1.** Los resultados vigentes están en [pruebas.md](pruebas.md) y en
> [registro-hallazgos-fase-2.md](registro-hallazgos-fase-2.md).

# Resultados de las revisiones

Fecha: 5 de diciembre de 2026.

## Verificación final

| Verificación | Resultado |
|---|---|
| `npm run typecheck` | Sin errores |
| `npm test` (Vitest) | 54 de 54 pruebas aprobadas |
| `npm run e2e` (Playwright, Chromium 1920×1080) | 12 de 12 pruebas aprobadas |
| `npm run build` | Correcto: 1 HTML, 1 JS (≈ 386 kB; 122 kB gzip), 1 CSS (≈ 26 kB) |
| Build de producción bajo CSP | Carga y reproduce sin errores de consola |
| `npm audit --omit=dev` | 0 vulnerabilidades |

## Revisiones independientes

Cuatro revisores independientes (subagentes sin acceso de escritura) examinaron la aplicación. La revisión de QA adversarial se integró con la de frontend.

### 1. Ingeniería de datos (rigor técnico)

12 hallazgos (2 altos, 6 medios, 4 bajos). Confirmó determinismo, conservación de registros y exactitud de las cifras de los capítulos 2 a 5 y 11.

| Hallazgo | Severidad | Acción |
|---|---|---|
| Un lote abortado entre escritura y publicación duplicaba filas si el destino no era idempotente | Alto | **Corregido**: la escritura del lote es atómica (pre-commit). Prueba añadida |
| En el capítulo 7 Microbatch resultaba más rápido que Streaming por coincidencia de llegadas y disparos | Alto | **Corregido**: llegadas desfasadas; notas y respuesta reescritas. Prueba añadida |
| Pseudocódigo exactly-once con el offset fuera de la transacción | Medio | **Corregido**: offset dentro de la transacción y commit antes de publicar (también en el motor) |
| `dashboard.publish(state)` no correspondía con lo publicado | Medio | **Corregido**: `dashboard.refresh(sink)`; el indicador se lee del destino |
| Las ventanas no deduplicaban | Medio | **Corregido** (deduplicación propia). Que lean de la fuente y no del pipeline queda documentado como limitación |
| At-most-once con fila ya escrita dejaba el dashboard desactualizado | Medio | **Corregido**. Prueba añadida |
| Sesiones partidas con inactividad exactamente igual al gap | Medio | **Corregido**: límite inclusivo |
| Respuesta sobre carga sostenida solo cierta para la latencia máxima | Medio | **Corregido** el texto |
| Sliding: los primeros eventos caían en una sola ventana | Bajo | **Corregido**. Prueba añadida |
| Incidente de pérdida mezcla ajustes de productor y consumidor; armado de un solo disparo | Bajo | Texto aclarado; documentado como limitación |
| Backpressure sin efecto medible en la latencia (fuente de lazo abierto) | Bajo | Textos corregidos; documentado como limitación |
| "Throughput mide capacidad"; espera medida hasta el último intento | Bajo | Texto corregido; métrica documentada |

### 2. Frontend y QA adversarial

12 hallazgos (1 crítico, 2 altos, 6 medios, 3 bajos). Sin excepciones ni errores de consola en uso normal; sin fugas de `requestAnimationFrame` ni de listeners.

| Hallazgo | Severidad | Acción |
|---|---|---|
| Aumentar la fuente (A+) desbordaba el layout y dejaba controles inalcanzables | Crítico | **Corregido** (columna del grid acotada) |
| Atajos inactivos según dónde quedara el foco | Alto | **Corregido**: siguen activos en deslizadores y botones; los selectores liberan el foco |
| El laboratorio bloqueaba el hilo principal al arrastrar parámetros | Alto | **Mitigado**: recálculo diferido al soltar y tope de 1500 eventos (incluye duplicados) |
| Diagrama poco legible a 1366×768 con métricas | Medio | No corregido: la app está diseñada para 1920×1080 (limitación documentada) |
| Panel lateral vacío al retirar un incidente con su evento seleccionado | Medio | **Corregido** |
| Velocidad real distinta de la nominal según el tamaño de la traza | Medio | **Corregido en parte**: el modo se fija por tipo de escenario; en los guiados la pausa por operación es intencional (documentado) |
| Avanzar al final retrocedía el reloj; flechas activas en el capítulo 12 | Medio | **Corregido** |
| Incidente inyectado al final sin efecto pero listado como activo | Medio | **Corregido**: botones deshabilitados al final |
| Accesibilidad: diálogo sin foco; demasiadas paradas de tabulador | Medio | **Corregido en parte**: foco inicial y `aria-modal`; los paquetes salen del orden de tabulación. Pendiente: navegación con flechas en pestañas |
| Teclas 1–4 y Esc inconsistentes con la interfaz | Bajo | **Corregido**. El botón Métricas sigue visible en capítulos sin panel de métricas |
| Textos del SVG fuera de su caja | Bajo | **Corregido** |
| "Ver demostración" reabría la misma pregunta | Bajo | **Corregido** |

### 3. Pedagógica

15 hallazgos (3 altos, 9 medios, 3 bajos). Fortalezas señaladas: combate el sesgo "streaming siempre es mejor", preguntas con ciclo predecir–observar–explicar, tratamiento riguroso de garantías de entrega y de los conceptos de tiempo.

| Hallazgo | Acción |
|---|---|
| Orden del commit en exactly-once; sesgo de latencia en el capítulo 7 | **Corregidos** (ver revisión 1) |
| Conexión con gobernanza poco integrada | **Corregido**: ideas clave del capítulo 12, pregunta nueva sobre cifra oficial y auditoría (cap. 10), lecturas de gobernanza reescritas |
| Backpressure presentado como propio de un log tipo Kafka | **Corregido** el texto |
| Afirmaciones absolutas (misma lógica, convergencia, ventanas) | **Matizadas** |
| Capítulo 11 sugería que Batch es inmune a fallos; faltaba definir checkpoint | **Corregido**: notas nuevas |
| Costo por registro de Batch menor sin advertirlo | **Corregido**: notas en el capítulo 8 y en la guía |
| Caso de fraude presentado como decisión en streaming | **Corregido** |
| Preguntas 12 y 13 poco discriminantes | **Reescritas** |
| Etiquetas de operación mezcladas en inglés y español | **Unificadas** en español |
| Explicación del carril Streaming visible en los capítulos de ventanas | **Corregido**: sigue al carril de ventanas |
| Unificar "microbatch/microlote" y "frescura/oportunidad/latencia" | Pendiente (menor) |

### 4. Seguridad

Sin hallazgos altos ni medios; sin secretos; sin sumideros XSS (`innerHTML`, `eval`…), sin peticiones de red ni recursos externos; lectura de `localStorage` validada.

| Hallazgo | Severidad | Acción |
|---|---|---|
| Store expuesto como `window.__dvl` en producción | Bajo | **Corregido**: solo en desarrollo |
| `setParam` sin validar límites (intervalo 0 congelaba la pestaña desde la consola) | Bajo | **Corregido**: claves conocidas, rango, paso y opciones válidas |
| Sin CSP en producción | Bajo | **Corregido**: CSP estricta inyectada solo en el build. `frame-ancestors` requiere cabeceras del servidor |
| `.gitignore` incompleto | Informativo | **Corregido** |
| Ruta de capturas dependiente de Windows | Informativo | **Corregido** (`fileURLToPath`) |
| Playwright reutiliza el servidor que esté en el puerto 5173 | Informativo | Aceptado |

## Pendientes conocidos

- Legibilidad por debajo de 1920×1080 con métricas y panel docente abiertos.
- Navegación con flechas en las pestañas y recorrido completo con lector de pantalla.
- Unificación terminológica menor (microbatch/microlote).
- Pruebas en Firefox y Safari.
