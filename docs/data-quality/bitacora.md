# Bitácora de avance — Fase 4: Data Quality & Integrity

Registro para retomar el trabajo tras una interrupción. Base: commit `badd618` (cierre Fase 3).

## Asignación real de modelos

- **Opus 5.5** (sesión principal): dirección técnica, especificación, núcleo del dominio, integración y commits.
- **Sonnet** (subagentes): implementación delegada (perfilamiento, ML, generador, interfaz) y revisiones independientes.
- Ninguna asignación quedó sin configurar en esta fase.

## Commits

| Commit | Incremento | Contenido | Autor principal |
|---|---|---|---|
| `003b86b` | A | Tipos, dataset base, reglas declarativas, motor de evaluación, métricas | Opus |
| `95bed85` | A | Especificación; perfilamiento, RNG y experimento de ML | Opus / Sonnet |
| `49f33f0` | C | Índice ponderado, adecuación al propósito, remediación trazable | Opus |
| `4b70f9b` | C/D | Integridad DML, causa raíz, gobernanza; generador y verdad de referencia | Opus / Sonnet |

## Estado

- Gate Fase 3 (`ba77099`): revisión independiente en curso.
- Incremento B (experiencia vertical con matriz): en curso (Sonnet).
- Pruebas de dominio: `dq-domain` 17, `dq-treatment` 12, `dq-profiling` 20, `dq-ml` 24, `dq-generator` 17, `dq-integrity` 10.

## Dudas abiertas registradas

- `compareDetections` cuenta como FP los FAIL de reglas ajenas al manifiesto (las 7 base). Decisión: los capítulos de verdad de referencia evalúan solo las 7 reglas base; documentado como límite.
- Los ajustes por capacidad del generador (`source: 'capacity'`) deben mostrarse en la interfaz.
