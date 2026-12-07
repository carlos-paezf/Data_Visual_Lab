# Benchmarks — Data Quality & Integrity

Fecha: 2026-12-07. Equipo: Windows 11 (win32-x64), Node v22.15.0, Chromium de Playwright, 1920×1080. Los tiempos
son del simulador en este equipo; sirven para comparar, no como promesa en otros equipos.

## Dominio, sin navegador (`npm run bench` → `bench-results/dq-dominio.json`)

Script: `bench/dq.bench.ts`. Hace calentamiento JIT y mide la media de 3 repeticiones (10 en paso y checkpoints).
El ML se mide con n = max(200, N), porque el experimento no admite menos de 200 filas.

| N (base) | Generar | Evaluar | Paso | Perfil | Verdad | ML |
|---:|---:|---:|---:|---:|---:|---:|
| 10 000 | 72 ms | 117 ms | 7,6 ms | 145 ms | 45 ms | 663 ms |

Las demás filas, de 10 a 5.000, están en el JSON.

## Interfaz en producción (`scripts/bench-dq-ui.mjs` → `bench-results/dq-ui-produccion.json`)

```powershell
$env:VITE_DVL_BENCH=1; npx vite build --outDir <dir>; npx vite preview --outDir <dir> --port 4175
$env:BENCH_URL='http://localhost:4175/'; node scripts/bench-dq-ui.mjs dq-ui-produccion
```

Medido en el capítulo 16, modo Laboratorio. La columna «pintado» incluye dos fotogramas de espera; por debajo de
unos 33 ms no se puede medir.

| N (base) | Celdas | Generar (pintado) | Ir al final | Cambiar vista | Página | Tareas largas (máx.) | DOM | Heap |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 10 | 77 | 224 ms¹ | 97 ms | ≈ 33 ms | 33 ms | 0 | 867 | 5 MB |
| 100 | 749 | 51 ms | 30 ms | ≈ 33 ms | 49 ms | 0 | 1 957 | 6 MB |
| 500 | 3 745 | 43 ms | 32 ms | ≈ 33 ms | 35 ms | 0 | 2 015 | 7 MB |
| 2 000 | 14 980 | 93 ms | 17 ms | ≈ 33 ms | 32 ms | 1 (84 ms) | 2 015 | 10 MB |
| 5 000 | 37 450 | 182 ms | 31 ms | ≈ 33 ms | 33 ms | 1 (174 ms) | 2 015 | 19 MB |
| 10 000 | 74 900 | 331 ms | 24 ms | ≈ 33 ms | 34 ms | 1 (322 ms) | 2 015 | 35 MB |

¹ Primera medición tras la carga (incluye el montaje inicial).

## Capacidad oficial

- **Generador:** hasta 10.000 registros base, unas 10.700 filas efectivas y 74.900 celdas. Regenerar cuesta unos
  0,33 s, con una única tarea larga. Navegar, cambiar de vista y de página se queda en el suelo de medición. El DOM
  está acotado a unos 2.000 nodos porque la matriz dibuja 50 filas por página (ARQ4-03).
- **ML:** hasta 10.000 filas, con unos 0,5–0,7 s por cambio en el hilo principal, señalados con «Calculando…».
  El máximo era 20.000; se redujo porque bloqueaba unos 1,5 s (QA-09).
- **Memoria:** sin fugas en la medición del revisor de frontend (desarrollo): el heap quedó estable en 30 vueltas
  por los 16 capítulos (51,0 → 51,4 MB).
