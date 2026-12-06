# Pruebas

## Cómo ejecutarlas

```powershell
npm run typecheck
```

```powershell
npm test
```

```powershell
npm run e2e
```

`npm run e2e` levanta el servidor de desarrollo si no está activo (puerto 5173).

## Pruebas unitarias del motor (`tests/engine.test.ts`)

Se ejecutan sin navegador, directamente sobre el motor. Cubren los 20 puntos mínimos de la especificación:

| # | Verificación |
|---|---|
| 1 | Ambas arquitecturas reciben la misma secuencia de eventos |
| 2 | Se generan exactamente seis transacciones |
| 3 | El agregado final es $400.000 en ambas |
| 4 | Batch no procesa antes de su disparo |
| 5–6 | Composición de los lotes ($225.000 y $175.000) |
| 7 | Streaming publica 0,5 s después de cada llegada |
| 8 | Las métricas se calculan desde el estado |
| 9, 10, 12 | Pausar, cambiar la velocidad o reiniciar no alteran la traza |
| 11 | Retroceder restaura exactamente el estado |
| 13 | Conservación y trazabilidad de cada evento |
| 14 | Deduplicación, con y sin destino idempotente |
| 15 | Los incidentes cambian el comportamiento y no alteran el pasado |
| 16–17 | Ventanas tumbling, sliding y session; tardíos con políticas drop, update y side; allowed lateness; event time frente a processing time |
| 18 | Fallos, reintentos y garantías at-most / at-least / exactly-once |
| 19 | La línea de código resaltada corresponde a la operación ejecutada |
| 20 | Las series de las gráficas coinciden con el estado del motor |

Además: escritura atómica del lote ante fallos, orden del commit en exactly-once, deduplicación en ventanas, Microbatch, orden determinístico dentro de un mismo instante, transiciones válidas del ciclo de vida, presión y paralelismo (consumer lag, consumidores frente a particiones), reproducibilidad por semilla, rendimiento (100 eventos/s durante 20 s) y explicación contextual completa para cada operación.

## Pruebas de extremo a extremo (`e2e/app.spec.ts`)

Chromium a 1920×1080 sobre la aplicación real. Cada prueba falla si aparece algún error en la consola.

1. Carga del capítulo 1 sin peticiones externas.
2. Reproducir avanza el reloj y pausar lo congela.
3. La velocidad no altera el resultado ($400.000 en ambas arquitecturas).
4. Avanzar y retroceder restaura exactamente el estado.
5. Los paquetes visibles coinciden con los registros lógicos.
6. El código resaltado sigue a la operación ejecutada.
7. Atajos de teclado.
8. Navegación entre capítulos y línea de tiempo.
9. Modo guiado: pausa con pregunta y respuesta oculta hasta revelar.
10. Inyección de incidentes: cambia la lógica y no altera el pasado.
11. Inspector de registros y detalle de componentes.
12. Laboratorio: los parámetros recalculan y la configuración persiste.

## Capturas

`node scripts/capturas.mjs` genera las imágenes de `docs/capturas/` a 1920×1080 con el servidor de desarrollo activo.

## Resultados

Los resultados de la última ejecución y de las revisiones independientes están en [revisiones.md](revisiones.md).
