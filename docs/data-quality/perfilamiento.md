# Perfilamiento de datos (`profiling.ts`)

El perfil describe los valores de una columna **sin aplicar reglas**. Un hallazgo estadístico no es una
incidencia: −45.000 cae fuera de las cercas de Tukey y además incumple VAL-01; 150.000 (R06) está dentro de las
cercas y aun así es inexacto según facturación (ACC-01).

| Elemento | Método |
|---|---|
| Cuartiles | Interpolación lineal tipo 7 de Hyndman–Fan: h = (n − 1)·p sobre los datos ordenados |
| Desviación típica | Muestral (n − 1); `null` si n < 2 |
| Atípicos | Cercas de Tukey Q1 − 1,5·IQR y Q3 + 1,5·IQR: «potencialmente atípico», no error |
| Histograma | Intervalos de igual ancho; el último incluye el máximo. Si el ancho no es finito (valores extremos), un solo intervalo |
| Patrones | Letra → a, dígito → 9; colapso opcional de repeticiones |
| Tipos detectados | `integer`, `decimal`, `nonFinite` (NaN/±∞), `text`, `date`, `boolean`, `null` |
| Número como texto | «1250» se cuenta como texto y como número guardado como texto; no entra en los estadísticos |

Escenario base (importe de ventas): Q1 = 62.500, mediana = 90.000, Q3 = 117.500, cercas [−20.000; 200.000].

`compareProfiles` muestra qué cambia en el perfil tras imputar o retirar filas (`imputeColumn`, `dropRows`): la
mediana imputada estrecha la dispersión y puede ocultar el problema original.

Pruebas: `tests/dq-profiling.test.ts`.
