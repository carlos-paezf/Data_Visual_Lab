/**
 * Precisión de los detectores de incidentes en la integración del Incremento D.
 *
 * Con la caché del incidente 5 el PEP entrega sin registro `decision` propio, pero respaldado por el `auditSeq` de la decisión
 * cacheada. Eso no es evidencia perdida: el detector del incidente 10 no debe informarlo (falso positivo hallado por D3).
 */
import { describe, expect, it } from 'vitest';
import { detectAll } from '../src/simulations/data-governance/domain';
import { CH14_SCRIPT } from '../src/simulations/data-governance/content/chapters/ch14';
import { runScript } from '../src/simulations/data-governance/state/script';

describe('detectores de incidentes', () => {
  it('el guion del capítulo 14 (incidentes 5 y 6) no se atribuye al incidente 10', () => {
    const run = runScript(CH14_SCRIPT);
    const found = detectAll(run);
    expect(found).toContain('revocation-not-applied');
    expect(found).toContain('expired-exception');
    expect(found).not.toContain('missing-audit-evidence');
  });
});
