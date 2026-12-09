import type { CodeLine, Listing, ListingExtension } from '../code';
import type { CodeRef } from '../codeRefs';

/**
 * Listados de la línea de trabajo L5 (capítulos 15 y 16). No se importa `DISCLAIMER` de `../code`: ese módulo importa este y la
 * dependencia circular dejaría la constante sin inicializar; el texto es el mismo y una prueba lo comprueba.
 */
const HDR = 'Ilustrativo; no es una configuración ejecutable de PostgreSQL ni de Debezium';
const L = (id: string, text: string, ...refs: CodeRef[]): CodeLine => ({ id, text, ...(refs.length ? { refs } : {}) });

/** Reconciliación por clave con FULL OUTER JOIN (capítulo 15). El esperado lo calcula un oráculo independiente, nunca la canalización. */
const RECON_KEY: Listing = {
  kind: 'recon-key', label: 'Conciliación por clave', file: 'reconciliacion_por_clave.sql', dialect: 'SQL (PostgreSQL declarado)', lang: 'sql', comment: '--',
  lines: [
    L('rk.hdr', `-- ${HDR}`),
    L('rk.h1', '-- Una fila por clave: categoría, valores y diferencia monetaria'),
    L('rk.h2', '-- La comparación se ejecuta sobre un destino legible y un esperado calculado al mismo corte'),
    L('rk.with', 'WITH destino AS ('),
    L('rk.dest1', '  SELECT txn, count(*) AS copias, min(cliente) AS cliente, sum(importe) AS importe, max(row_version) AS row_version'),
    L('rk.dest2', '  FROM ventas_replica GROUP BY txn'),
    L('rk.base', '), comparada AS ('),
    L('rk.sel', '  SELECT COALESCE(e.txn, d.txn) AS txn, e.importe AS esperado, d.importe AS destino, d.copias,', 'sql.reconcile.compare'),
    L('rk.case1', "         CASE WHEN d.txn IS NULL THEN 'falta'                          -- en origen, no en destino"),
    L('rk.case2', "              WHEN e.txn IS NULL THEN 'sobra'                          -- en destino, no en origen"),
    L('rk.case3', "              WHEN d.copias > 1 THEN 'duplicada'                       -- más de una fila vigente"),
    L('rk.case4', "              WHEN d.cliente IS DISTINCT FROM e.cliente OR d.importe <> e.importe"),
    L('rk.case5', "                   OR d.row_version IS DISTINCT FROM e.row_version THEN 'distinta'  -- el motor del simulador no compara row_version cuando el destino lo trae nulo (lo tolera como coincidente); en este SQL un nulo sí cuenta como distinto"),
    L('rk.case6', "              ELSE 'coincide' END AS categoria"),
    L('rk.from', '  FROM esperado_oraculo e FULL OUTER JOIN destino d ON d.txn = e.txn  -- esperado = origen confirmado al corte'),
    L('rk.close', ')'),
    L('rk.out1', "SELECT c.txn, c.esperado, c.destino, COALESCE(c.destino, 0) - COALESCE(c.esperado, 0) AS diferencia_cop,"),
    L('rk.out2', "       CASE WHEN c.categoria IN ('falta', 'sobra', 'distinta') AND p.txn IS NOT NULL THEN 'pendiente'"),
    L('rk.out3', '            ELSE c.categoria END AS categoria  -- una clave que ya coincide no queda pendiente'),
    L('rk.out4', 'FROM comparada c LEFT JOIN eventos_confirmados_sin_aplicar p ON p.txn = c.txn'),
    L('rk.out5', "WHERE c.categoria <> 'coincide' OR p.txn IS NOT NULL;"),
    L('rk.agg.h', '-- Agregados: filas, suma de importe y diferencia monetaria'),
    L('rk.agg', 'SELECT count(*) AS filas, sum(importe) AS suma_cop FROM ventas_replica;  -- se compara con el esperado'),
  ],
};

/** Pseudocódigo del laboratorio (capítulo 16): solicitado → aceptado → efectivo, hipótesis previa, ejecución diferida y comparación. */
const LAB: Listing = {
  kind: 'lab', label: 'Laboratorio', file: 'laboratorio.pseudo', dialect: 'Pseudocódigo', lang: 'pseudo', comment: '#',
  lines: [
    L('lab.hdr', `# ${HDR}`),
    L('lab.req', 'solicitado = leer_parametros()  # tal como los escribió quien experimenta'),
    L('lab.acc', 'aceptado = validar(solicitado)  # tipos, enteros y rangos; cada ajuste lleva su motivo'),
    L('lab.vol', 'si aceptado.operaciones > 5000 y no experimental: aceptado.operaciones = 5000'),
    L('lab.eff', 'efectivo = coordinar(aceptado)  # proporciones que suman 100; rechazar combinaciones incompatibles'),
    L('lab.hyp', 'hipotesis = registrar(enunciado, divergencias, diferencia_cop)  # ANTES de ejecutar; queda congelada'),
    L('lab.gen', 'guion = generar_guion(efectivo, semilla)  # misma semilla, mismo guion'),
    L('lab.defer', 'tras_pintar_un_fotograma(): mostrar("Ejecutando…")'),
    L('lab.run', '  intentar: corrida = ejecutar(guion, estrategia(efectivo))'),
    L('lab.exp', '  esperado = oraculo(guion, corte)  # independiente del motor'),
    L('lab.rec', '  reconciliacion = reconciliar(esperado, destino(corrida))  # por clave'),
    L('lab.cmp', '  comparar(hipotesis, metricas(corrida), reconciliacion)  # aritmética, sin IA'),
    L('lab.fin', '  finalmente: ocultar("Ejecutando…")'),
  ],
};

export const l5Code: ListingExtension = { listings: [RECON_KEY, LAB] };
