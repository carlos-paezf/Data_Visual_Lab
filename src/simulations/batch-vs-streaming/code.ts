import type { Lane, SimConfig } from '../../engine/types';

export interface CodeLine { text: string; key?: string }
export interface Listing {
  file: string;
  kind: 'Python simplificado' | 'Pseudocódigo';
  /** Aclaración obligatoria: qué partes NO son funcionalidades nativas. */
  disclaimer: string;
  lines: CodeLine[];
}

/** Claves de operación que no corresponden a una instrucción del programa (eventos externos). */
export const NON_CODE_KEYS = ['incident', 'crash', 'source', 'rebalance', 'w_retract'];

const L = (text: string, key?: string): CodeLine => ({ text, key });

const HELPERS = 'now(), read_pending(), new_batch_id(), is_valid(), normalize(), reject(), sink y dashboard son funciones y objetos de ejemplo definidos en otro módulo: no son APIs nativas de Python.';

function batchListing(file: string, cfg: SimConfig, micro: boolean): Listing {
  const p = micro ? cfg.micro : cfg.batch;
  return {
    file, kind: 'Python simplificado', disclaimer: HELPERS,
    lines: [
      L(`# ${file} · ${micro ? 'microlotes' : 'procesamiento por lotes'}`),
      L(`INTERVAL = ${p.interval / 1000}          # segundos entre ejecuciones`),
      L('staging, seen = [], set()'),
      L('next_run = INTERVAL'),
      L(''),
      L('def ingest(record):'),
      L('    record["arrival"] = now()', 'ingest'),
      L('    staging.append(record)       # se acumula, no se procesa', 'append'),
      L(''),
      L('def run_batch(batch_id):'),
      L('    batch = read_pending(staging)', 'read'),
      L('    valid = []'),
      L('    for r in batch:'),
      L('        if not is_valid(r):      # estructura y dominio', 'validate'),
      L('            reject(r); continue'),
      L('        if r["tx_id"] in seen:   # duplicado', 'dedup'),
      L('            reject(r); continue'),
      L('        seen.add(r["tx_id"])'),
      L('        valid.append(r)'),
      L('    rows = [normalize(r) for r in valid]', 'transform'),
      L('    total = sum(r["amount_cop"] for r in rows)', 'aggregate'),
      L('    sink.write(batch_id, rows)   # atómico: visible al confirmar', 'persist'),
      L('    dashboard.refresh(sink)      # commit del lote; acumulado', 'publish'),
      L(''),
      L('while True:                      # scheduler'),
      L('    if now() >= next_run:', 'trigger'),
      L('        run_batch(new_batch_id())'),
      L('        next_run += INTERVAL'),
    ],
  };
}

function streamListing(cfg: SimConfig): Listing {
  const d = cfg.stream.delivery;
  const tail: CodeLine[] = d === 'exactly-once'
    ? [
      L('    tx = sink.begin_transaction()'),
      L('    tx.write(row)                # pre-commit, aún no visible', 'persist'),
      L('    tx.add_offset(msg)           # el offset viaja en la MISMA transacción'),
      L('    tx.commit()                  # fila + offset: todo o nada', 'commit'),
      L('    dashboard.refresh(sink)      # visible solo tras el commit', 'publish'),
    ]
    : [
      L('    sink.write(row)', 'persist'),
      L('    dashboard.refresh(sink)      # el indicador se lee del destino', 'publish'),
      ...(d === 'at-least-once' ? [L('    consumer.commit(msg)         # ack DESPUÉS de procesar', 'commit')] : []),
    ];
  const skip = d === 'at-most-once' ? '' : '; consumer.commit(msg)';
  return {
    file: 'streaming.py', kind: 'Python simplificado',
    disclaimer: `broker, consumer, serialize(), deserialize(), dead_letter(), is_valid(), normalize(), sink y dashboard son objetos de ejemplo: no son APIs nativas de Python ni de un cliente concreto. Garantía configurada: ${d}.`,
    lines: [
      L(`# streaming.py · consumidor continuo (${d})`),
      L('state = {"count": 0, "total": 0}'),
      L('seen = set()'),
      L(''),
      L('def produce(event):'),
      L('    broker.send("ventas", serialize(event))', 'produce'),
      L(''),
      L('while True:                      # consumidor siempre activo'),
      L('    msg = consumer.poll()        # siguiente offset disponible', 'poll'),
      L('    if msg is None:'),
      L('        continue'),
      ...(d === 'at-most-once' ? [L('    consumer.commit(msg)         # ack ANTES de procesar', 'commit_early')] : []),
      L('    event = deserialize(msg.value)'),
      L('    if not is_valid(event):      # estructura y dominio', 'validate'),
      L(`        dead_letter(event)${skip}`),
      L('        continue'),
      L('    if event["tx_id"] in seen:   # duplicado', 'dedup'),
      L(`        ${d === 'at-most-once' ? 'pass' : 'consumer.commit(msg)'}`),
      L('        continue'),
      L('    seen.add(event["tx_id"])'),
      L('    row = normalize(event)', 'transform'),
      L('    state["count"] += 1'),
      L('    state["total"] += row["amount_cop"]', 'aggregate'),
      ...tail,
    ],
  };
}

function windowListing(cfg: SimConfig): Listing {
  const w = cfg.windows;
  const event = w.timeMode === 'event';
  return {
    file: 'windows.pseudo', kind: 'Pseudocódigo',
    disclaimer: 'Pseudocódigo: resume lo que un motor como Apache Flink o Kafka Streams hace internamente. No es código ejecutable.',
    lines: [
      L(`# ventanas ${w.type} · ${event ? 'event time' : 'processing time'}`),
      L('al llegar evento e:'),
      L('# recibe los eventos que el consumidor ya validó y deduplicó'),
      L(`    t ← ${event ? 'e.event_time' : 'reloj_del_operador()'}`),
      L('    para cada ventana w que contiene t:'),
      L('        si w no existe: abrir w', 'w_open'),
      L('        si w está abierta: w.total += e.amount', 'w_assign'),
      ...(w.type === 'session' ? [L('        si e conecta dos sesiones abiertas: fusionarlas', 'w_merge')] : []),
      L(`        si w ya emitió: aplicar política "${w.latePolicy}"`, 'w_late'),
      ...(event
        ? [L(`    watermark ← max(event_time) − ${w.watermarkDelay / 1000} s`, 'w_watermark')]
        : []),
      L(event ? 'cuando watermark ≥ w.fin:' : 'cuando reloj ≥ w.fin:'),
      L('    emitir resultado(w); cerrar w', 'w_emit'),
    ],
  };
}

export function listingFor(lane: Lane, cfg: SimConfig): Listing | null {
  switch (lane) {
    case 'batch': return batchListing('batch.py', cfg, false);
    case 'micro': return batchListing('microbatch.py', cfg, true);
    case 'stream': return streamListing(cfg);
    case 'win': return windowListing(cfg);
    default: return null;
  }
}

const KEYWORDS = new Set([
  'def', 'for', 'in', 'if', 'not', 'while', 'continue', 'return', 'True', 'False', 'None', 'is', 'pass',
  'al', 'si', 'para', 'cada', 'cuando', 'que', 'no', 'es',
]);

export type Token = { t: 'kw' | 'str' | 'num' | 'com' | 'fn' | 'op' | 'id'; v: string };

/** Tokenizador mínimo para resaltado de sintaxis (Python y pseudocódigo). */
export function tokenize(line: string): Token[] {
  const out: Token[] = [];
  const re = /(#.*$)|("[^"]*"|'[^']*')|(\b\d+(?:\.\d+)?\b)|([A-Za-zÁÉÍÓÚáéíóúñ_][\wÁÉÍÓÚáéíóúñ]*)|(\s+)|(.)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m[1]) out.push({ t: 'com', v: m[1] });
    else if (m[2]) out.push({ t: 'str', v: m[2] });
    else if (m[3]) out.push({ t: 'num', v: m[3] });
    else if (m[4]) {
      const next = line[re.lastIndex];
      out.push({ t: KEYWORDS.has(m[4]) ? 'kw' : next === '(' ? 'fn' : 'id', v: m[4] });
    } else if (m[5]) out.push({ t: 'id', v: m[5] });
    else out.push({ t: 'op', v: m[6] });
  }
  return out;
}
