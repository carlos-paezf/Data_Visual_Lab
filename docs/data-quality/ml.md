# Calidad de datos para ML (`ml.ts`)

Experimento local y determinista de predicción de abandono (churn) con regresión logística entrenada por descenso de
gradiente (tasa 0,3, 500 épocas, L2 0,001, umbral 0,5). Sin red, sin reloj, sin IA en ejecución: todo el azar sale
de un PRNG con semillas derivadas (`rng.ts`).

## Tuberías

| Tubería | Datos | Preprocesamiento |
|---|---|---|
| Referencia | Limpios | Imputación por mediana + estandarización, ajustadas solo con entrenamiento |
| Contaminada | Con las contaminaciones pedidas | El mismo mínimo que la referencia |
| Tratada | Contaminados | + deduplicación antes de partir + winsorización 1/99 de entrenamiento |
| Fuga (experimental, inválida) | Limpios + `account_closure_notice`, derivada de la etiqueta | Se muestra separada y marcada `invalid` |

Partición estratificada 70/30. Métricas: matriz de confusión, exactitud, precisión, sensibilidad, F1 y métricas
por región (Andina, Caribe, Pacífica).

## Contaminaciones (laboratorio)

Ausentes MCAR (0–0,6), ruido gaussiano (0–3 σ), etiquetas invertidas (0–0,4), duplicados exactos (0–1), atípicos
+10 σ (0–0,2), desfase de medición solo en prueba (0–3 σ), subrepresentación de Pacífica solo en entrenamiento
(0–0,95), variables irrelevantes (0–20). Filas 200–10.000 (el máximo era 20.000; se bajó porque bloqueaba la
interfaz ~1,5 s por cambio, QA-09). `sanitizeConfig` acota e informa ajustes.

## Lecturas que el capítulo 14 debe sostener

- **El tratamiento no siempre mejora.** No hay tratamiento para etiquetas invertidas, desfase, subrepresentación ni
  variables irrelevantes, y no se retoca nada para que «gane». Con la semilla 42 y la configuración por defecto la
  tubería tratada no supera a la contaminada; en un barrido de 60 semillas mejora en 49 (DS-02). La afirmación es
  sobre esta configuración, no una ley.
- Diferencias menores de 0,5 puntos de F1 se presentan como ruido (DS-03).
- **Duplicados entre entrenamiento y prueba** inflan las métricas de la contaminada; deduplicar antes de partir lo
  corrige.
- **Fuga**: métricas excelentes e inválidas; la variable no existe en el momento de predecir.

Pruebas: `tests/dq-ml.test.ts`.
