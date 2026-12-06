# Benchmarks de rendimiento

Mediciones reproducibles de la Fase 2. Los datos crudos están en `bench-results/*.json`.

## Entorno y alcance

- Equipo de desarrollo del autor (Windows 11, Node 22.15, Chromium de Playwright). **Los valores absolutos dependen del equipo**: lo comparable son las proporciones antes/después y el orden de magnitud.
- Solo se midió en **Chromium**. Firefox y WebKit no están instalados en este entorno: su rendimiento **no está medido**.
- Carga: 50 eventos/s, 5 % de eventos inválidos, semilla 42. Perfil *equilibrado*: Streaming con 8 consumidores y 8 particiones, 100 ms por evento. Perfil *saturado* (solo motor): la carga supera la capacidad.
- El heap es orientativo. En Node depende de cuándo actúa el recolector (una medición llegó a ser negativa y no debe leerse como dato); en el navegador se usa `performance.memory`, que solo existe en Chromium.

## Cómo repetirlos

Motor (sin navegador):

```powershell
$env:BENCH_LABEL = 'motor'; npm run bench
```

Interfaz, sobre el servidor de desarrollo activo (`npm run dev`):

```powershell
node scripts/bench-ui.mjs ui-desarrollo
```

Interfaz, sobre una compilación de producción con el gancho de medición habilitado:

```powershell
$env:VITE_DVL_BENCH = '1'; npx vite build --outDir dist-bench
```

```powershell
npx vite preview --outDir dist-bench --port 4174 --strictPort
```

```powershell
$env:BENCH_URL = 'http://localhost:4174/'; node scripts/bench-ui.mjs ui-produccion
```

`scripts/perfil-ui.mjs` obtiene un perfil de CPU del hilo principal con el mismo escenario.

## Causa raíz del bloqueo del laboratorio

El perfil de CPU con 10 000 eventos (6,1 s de hilo principal para cargar, saltar e inyectar un incidente) repartía el tiempo así:

| Coste | Tiempo | Origen |
|---|---|---|
| Copias profundas (`structuredClone`) | ≈ 2,0 s | `History` guardaba 48 checkpoints del estado completo, cada uno O(eventos) |
| Comparación de props de React (solo en desarrollo) | ≈ 1,45 s | `sim` y `trace` se pasaban como props a `Lane`, `Source`, `Editor` y `Chart`; React 19 en desarrollo recorre las props que cambian para su registro de rendimiento |
| Recolector de basura | ≈ 0,9 s | Consecuencia de las dos anteriores |
| Reaplicar operaciones (`History.seek`) | ≈ 0,6 s | Lineal en operaciones; inevitable al saltar hacia delante |
| Formato de números (`toLocaleString`) | ≈ 0,5 s | El motor redacta una nota por operación y cada llamada creaba un formateador nuevo |

No era un problema de volumen de nodos: el diagrama ya usa representación agregada por encima de 150 eventos y el DOM se mantiene en torno a 1 500 nodos con cualquier volumen. Bajar el tope de eventos solo ocultaba estos costes.

## Cambios aplicados

1. **Formateadores reutilizados** en el motor (`Intl.NumberFormat` creado una vez). La simulación de 10 000 eventos pasa de 679 ms a 219 ms.
2. **Checkpoints proporcionales al tamaño**: 48 hasta 12 000 operaciones y menos a partir de ahí (mínimo 12). Reproducir toda la traza de 10 000 eventos pasa de 3 225 ms a 880 ms; retroceder sigue costando < 70 ms.
3. **`sim` y `trace` se leen del almacén**, no por props. Inyectar un incidente con 10 000 eventos en desarrollo pasa de 4 517 ms a 266 ms.
4. Ya existían desde la Fase 1 y se conservan: recálculo diferido 180 ms al soltar un deslizador y render agregado por encima de 150 eventos.

No se introdujo un Web Worker: tras los cambios, el recálculo con el tope del laboratorio queda por debajo de ~120 ms, y la medición no lo justifica.

## Motor (`npm run bench`), perfil equilibrado

| Eventos | Operaciones | Simular antes → después (ms) | Reproducir todo antes → después (ms) | Retroceder (ms) | Métricas (ms) |
|---:|---:|---:|---:|---:|---:|
| 100 | 1 814 | 10,7 → 6,3 | 22,7 → 34,0 | 1,2 | 0,10 |
| 500 | 7 501 | 45,6 → 17,2 | 153,1 → 139,2 | 3,0 | 0,35 |
| 1 500 | 21 305 | 116,3 → 63,0 | 402,8 → 253,3 | 8,2 | 0,45 |
| 3 000 | 42 035 | 211,6 → 72,0 | 859,1 → 234,3 | 18,3 | 0,82 |
| 10 000 | 138 599 | 678,6 → 219,4 | 3 225,0 → 880,3 | 69,1 | 3,28 |

Generar los eventos cuesta menos de 6 ms en todos los casos. Un paso adelante cuesta menos de 0,4 ms. Con 100 eventos la diferencia de «reproducir todo» está dentro del ruido de la medición.

Perfil saturado (después): simular 2,6 / 8,9 / 23,0 / 61,6 / 136,7 ms y reproducir todo 23 / 119 / 347 / 361 / 618 ms para 100 / 500 / 1 500 / 3 000 / 10 000 eventos.

## Interfaz, compilación de producción (después)

| Eventos | Recalcular y pintar (ms) | Ir al final y pintar (ms) | Retroceder y pintar (ms) | Inyectar incidente y pintar (ms) | FPS a 4× | Peor frame (ms) | Tareas largas | Nodos DOM | Heap (MB) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | 16 | 75 | 34 | 34 | 60 | 18,5 | 0 | 1 663 | 9 |
| 500 | 27 | 84 | 33 | 86 | 60 | 18,4 | 0 | 1 489 | 23 |
| 1 500 | 46 | 133 | 33 | 71 | 60 | 22,6 | 0 | 1 489 | 50 |
| 3 000 | 54 | 144 | 29 | 116 | 60 | 30,8 | 0 | 1 492 | 43 |
| 10 000 | 180 | 465 | 66 | 258 | 61 | 19,4 | 0 | 1 506 | 172 |

«Y pintar» incluye dos fotogramas de espera (≈ 33 ms), que es el suelo de la medición; por eso «paso y pintar» vale ≈ 33 ms en todos los tamaños y no se tabula. Las tareas largas (> 50 ms) se contaron durante 3 s de reproducción a 4×.

## Interfaz, servidor de desarrollo (antes → después)

| Eventos | Recalcular y pintar (ms) | Ir al final y pintar (ms) | Inyectar incidente y pintar (ms) | FPS a 4× |
|---:|---:|---:|---:|---:|
| 100 | 74 → 330* | 73 → 74 | 100 → 34 | 57 → 57 |
| 500 | 83 → 70 | 109 → 153 | 167 → 83 | 58 → 57 |
| 1 500 | 151 → 43 | 258 → 146 | 499 → 83 | 56 → 56 |
| 3 000 | 534 → 61 | 555 → 154 | 1 087 → 117 | 57 → 56 |
| 10 000 | 1 314 → 174 | 1 654 → 439 | 4 517 → 266 | 44 → 46 |

\* Primera carga de la serie: incluye el calentamiento del servidor de desarrollo, no es representativa.

## Conclusiones y límites declarados

- **Tope del laboratorio: 3 000 eventos** (antes 1 500). Hasta ahí, recalcular cuesta ≈ 55–120 ms y la reproducción se mantiene en 56–60 fps en Chromium.
- **10 000 eventos se midieron pero no se ofrecen en la interfaz**: funcionan (180–470 ms por acción, 60 fps en producción), pero el heap sube a ≈ 170 MB y saltar al final se acerca al medio segundo. No se declaran soportados.
- Por encima de 10 000 eventos **no hay medición**.
- No se midió en Firefox ni WebKit, ni en equipos de gama baja.
- Volumen lógico y visual están separados: el motor procesa todos los eventos; el diagrama dibuja paquetes individuales hasta 150 eventos y contadores agregados por etapa a partir de ahí.

## Verificación independiente (revisor de rendimiento)

Un revisor distinto del implementador repitió las mediciones (crudos en `bench-results/rev-*.json`).

| Medición (3 000 eventos, 4x) | Desarrollo | Producción |
|---|---|---|
| FPS con 10 gráficas + Lectura del resultado | 58,5–60,3 (repetición: 40–55) | 59,5–60,3 |
| Peor fotograma / tareas largas | 23–47 ms / 0 (repetición: hasta 77 ms / 14) | 20–51 ms / 0 |
| Perfil saturado, 6 gráficas × 2 pestañas | — | 58–60 fps, 0 tareas largas |
| 10 000 eventos (no ofrecido) | 33 fps | 54–60 fps, ≤ 1 tarea larga |
| Clic en pausa hasta pintar | 9–21 ms | 7–10 ms |
| Heap tras GC, 0 → 30 recálculos | 36,5 → 59,7 MB (estable) | 32,9 → 40,4 MB (estable) |
| `setParam` síncrono | 38–71 ms | 51–105 ms |

Precisiones que corrigen este documento:

- La cifra «56–60 fps» de la reproducción **vale para la compilación de producción**. En desarrollo el revisor obtuvo
  43–53 fps con `scripts/bench-ui.mjs` (y 33 fps con 10 000 eventos); depende de la carga del equipo.
- `scripts/bench-ui.mjs` solo mide la gráfica de backlog con la pestaña Código durante 3 s. La cobertura del resto de
  gráficas y de la Lectura del resultado procede de la medición del revisor, no de ese script.
- La causa raíz y el orden de magnitud del motor se reprodujeron (3 000 eventos: simular 80,6 ms frente a 72).
- Sin fugas de memoria en 30 recálculos.
- Pendiente: arrastrar la línea de tiempo hacia atrás pierde fotogramas (45 de 481 por encima de 33 ms; máximo 68 ms).

Estas mediciones son anteriores a las correcciones de la revisión (lectura del resultado, desplazamiento del editor);
no se repitió el benchmark de interfaz después de ellas.
