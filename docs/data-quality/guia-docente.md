# Guía docente — Data Quality & Integrity

Simulador local y estático: no necesita red, no envía datos y todos los datos son sintéticos. Se abre desde la
biblioteca (tarjeta «Data Quality & Integrity»).

## Modos

| Modo | Para qué | Qué cambia |
|---|---|---|
| Presentación | Proyectar y narrar | Banda de 10 campos y explicaciones visibles; reproducción automática |
| Exploración | Que el grupo pregunte «¿y si…?» | Navegación libre por pasos, vistas e inspector |
| Laboratorio | Cambiar parámetros | Pesos y políticas del índice (cap. 11), contaminación del modelo (cap. 14), tasas del generador (cap. 16). Las entradas se confirman con Enter o al salir del campo; Esc cancela. Lo que el dominio acota se muestra como ajuste (pedido / aplicado / motivo) |
| Evaluación | Preguntar sin dar la respuesta | Se ocultan explicaciones, resultados interpretados, clasificaciones, actores y rótulos que responden; quedan los datos observables. El candado persiste al cambiar de capítulo, de variante, de simulador y al recargar |

## Recorrido sugerido (90 minutos)

1. **Cap. 1 y 10 (20 min).** Matriz registro × regla por regla y por celda. Pregunta guía: ¿7 incidencias son 7
   registros malos? (No: 6 registros; R03 tiene dos.) Variante «Referencia caída»: un ERROR no es un FAIL.
2. **Caps. 3–8 (25 min).** Una dimensión por capítulo. Puntos clave: nulo opcional (no aplica), válido e inexacto
   (R06), 80 % sobre el 50 %, 1 excedente frente a 2 en grupo, R05 no evaluable, el umbral cambia el veredicto.
3. **Cap. 2 (10 min).** El perfil marca −45.000 como atípico; 150.000 (inexacto) no lo es.
4. **Caps. 9 y 11 (15 min).** Restricción frente a detección; índice 89,81 % «no apto» por bloqueantes.
5. **Caps. 12, 13 y 15 (15 min).** Causa raíz con hipótesis rotuladas; el plan responsable baja consistencia y
   oportunidad al retirar registros que cumplían; la excepción de R07 mantiene la falla técnica.
6. **Caps. 14 y 16 (opcional, 15 min).** El tratamiento no siempre mejora; la fuga da métricas excelentes e
   inválidas; precisión y sensibilidad frente a la verdad de referencia, anomalías enmascaradas.

## Preguntas y evaluación

34 preguntas formativas, con respuesta y explicación ocultas en modo Evaluación. Las cifras de las preguntas
salen del motor; las pruebas (`tests/dq-module.test.ts`) fallan si el escenario cambia y una pregunta deja de ser
cierta.

## Limitaciones que conviene decir en clase

Ver [limitaciones.md](limitaciones.md). El candado de Evaluación es un control pedagógico: quien abra las
herramientas del navegador puede eludirlo. En particular: el código Pandas/SQL/Pandera es ilustrativo (el simulador calcula con su
propio dominio), los roles son genéricos y el modelo de ML es una regresión logística didáctica.
