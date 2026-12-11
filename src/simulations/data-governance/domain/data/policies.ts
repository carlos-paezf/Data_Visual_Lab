/**
 * Política canónica FICTICIA de la empresa del simulador (especificación §4.2). No es asesoría legal ni reproduce la
 * política de ninguna organización real. `v1` rige desde `t = 0`; `v2` desde `t = 25` (escenario 9).
 */
import { deepFreeze } from '../util/freeze';
import { DIFF_HISTORY, DIFF_WINDOW, K_V1, K_V2 } from '../limits';
import type { DenyRule, Obligation, PermitRule, PolicySet, ResourceSelector, Rule } from '../types';

const all = (...assets: string[]): ResourceSelector => ({ assets, columns: '*' });
const cols = (asset: string, ...columns: string[]): ResourceSelector => ({ assets: [asset], columns });
const MASK_IDS: readonly Obligation[] = [
  { kind: 'mask', column: 'nombre', method: 'total' },
  { kind: 'mask', column: 'documento', method: 'total' },
  { kind: 'mask', column: 'correo', method: 'total' },
];
const COMERCIAL = { kind: 'attr-eq', attr: 'area', value: 'comercial' } as const;

const permit = (r: Omit<PermitRule, 'effect' | 'structural' | 'exceptionable'>): PermitRule => ({ ...r, effect: 'permit', structural: false, exceptionable: false });
const deny = (id: string, builtin: DenyRule['builtin'], structural: boolean, description: string): DenyRule => ({ id, effect: 'deny', builtin, structural, exceptionable: !structural, description });

function rules(k: number, mktNeedsTraining: boolean): Rule[] {
  return [
    permit({ id: 'P-CAT-GOLD', description: 'Cualquier rol consulta el catálogo de Gold.', target: { roles: '*', operations: ['catalog-view'], resources: [all('gold.*')], purposes: '*' }, obligations: [] }),
    permit({ id: 'P-CAT-REST', description: 'Cualquier rol consulta el catálogo de las demás capas, sin estadísticas de lo que no puede leer en claro.', target: { roles: '*', operations: ['catalog-view'], resources: [all('crm.*', 'ventas.*', 'bronze.*', 'silver.*')], purposes: '*' }, obligations: [{ kind: 'redact-metadata' }] }),
    permit({ id: 'P-ANA-AGG', description: 'El analista comercial lee ventas agregadas por ciudad.', target: { roles: ['analyst'], operations: ['read-aggregate'], resources: [all('gold.ventas_ciudad')], purposes: ['analisis-comercial'] }, condition: COMERCIAL, obligations: [{ kind: 'suppress-small-groups', k }] }),
    permit({ id: 'P-ANA-AGG-SILVER', description: 'El analista comercial agrega ventas de Silver unidas a ciudad y segmento.', target: { roles: ['analyst'], operations: ['read-aggregate'], resources: [all('silver.ventas'), cols('silver.clientes', 'cliente', 'ciudad', 'segmento')], purposes: ['analisis-comercial'] }, condition: COMERCIAL, obligations: [{ kind: 'suppress-small-groups', k }] }),
    permit({ id: 'P-ANA-VENTAS', description: 'El analista comercial lee ventas de Silver sin saber de quién son.', target: { roles: ['analyst'], operations: ['read'], resources: [all('silver.ventas')], purposes: ['analisis-comercial'] }, condition: COMERCIAL, obligations: [{ kind: 'project-only', columns: ['txn', 'fecha', 'importe', 'canal'] }] }),
    permit({ id: 'P-EXPORT-AGG', description: 'El analista comercial exporta el agregado por ciudad, marcado.', target: { roles: ['analyst'], operations: ['export'], resources: [all('gold.ventas_ciudad')], purposes: ['analisis-comercial'] }, condition: COMERCIAL, obligations: [{ kind: 'suppress-small-groups', k: K_V1 }, { kind: 'watermark' }] }),
    permit({ id: 'P-AUD', description: 'El auditor formado en privacidad lee clientes enmascarados y no exporta.', target: { roles: ['auditor'], operations: ['read'], resources: [all('silver.clientes')], purposes: ['auditoria-cumplimiento'] }, condition: { kind: 'attr-eq', attr: 'formacion_privacidad', value: true }, obligations: [{ kind: 'mask', column: 'documento', method: 'ultimos-4' }, { kind: 'mask', column: 'correo', method: 'dominio' }, { kind: 'no-export' }] }),
    permit({ id: 'P-ENG-TEMP', description: 'El ingeniero lee Bronze y Silver solo con una autorización temporal vigente, sin identificadores.', target: { roles: ['engineer'], operations: ['read'], resources: [all('bronze.*', 'silver.*')], purposes: ['operacion-plataforma'] }, condition: { kind: 'grant-active' }, obligations: MASK_IDS }),
    permit({ id: 'P-CUS', description: 'El custodio opera la plataforma sin ver identificadores.', target: { roles: ['custodian'], operations: ['read'], resources: [all('crm.*', 'bronze.*', 'silver.*')], purposes: ['operacion-plataforma'] }, obligations: MASK_IDS }),
    permit({ id: 'P-SCI', description: 'El científico modela con cuasi-identificadores y cliente seudonimizado.', target: { roles: ['scientist'], operations: ['read'], resources: [all('silver.clientes')], purposes: ['modelado-analitico'] }, obligations: [{ kind: 'project-only', columns: ['cliente', 'ciudad', 'rango_edad', 'segmento'] }, { kind: 'pseudonymize', column: 'cliente', mode: 'con-clave' }] }),
    permit({ id: 'P-MKT', description: mktNeedsTraining ? 'Marketing lee correos de quien consintió, si tiene formación en privacidad.' : 'Marketing lee correos de quien consintió.', target: { roles: ['marketing'], operations: ['read'], resources: [cols('silver.clientes', 'cliente', 'correo')], purposes: ['marketing-directo'] }, ...(mktNeedsTraining ? { condition: { kind: 'attr-eq', attr: 'formacion_privacidad', value: true } as const } : {}), obligations: [{ kind: 'row-filter', column: 'consentimiento_marketing', equals: true }] }),
    permit({ id: 'P-OWNER-APPROVE', description: 'Solo el Owner del activo aprueba autorizaciones y excepciones.', target: { roles: ['owner'], operations: ['grant-approve'], resources: [all('crm.*', 'ventas.*', 'bronze.*', 'silver.*', 'gold.*')], purposes: '*' }, condition: { kind: 'is-asset-owner' }, obligations: [] }),
    permit({ id: 'P-SUPRESION', description: 'El steward ejecuta la supresión que pide un titular, en todas las copias.', target: { roles: ['steward'], operations: ['delete'], resources: [all('crm.*', 'ventas.*', 'bronze.*', 'silver.*')], purposes: ['atencion-titular'] }, obligations: [] }),
    permit({ id: 'P-PUBLISH-GOLD', description: 'El ingeniero publica en Gold desde un origen con calidad aprobada.', target: { roles: ['engineer'], operations: ['publish'], resources: [all('silver.*')], purposes: ['operacion-plataforma'], publishTo: ['gold.*'] }, condition: { kind: 'source-quality', value: 'aprobada' }, obligations: [] }),
    deny('D-FINALIDAD', 'purpose-mismatch', false, 'No se expone una columna confidencial o restringida con una finalidad que la columna no admite.'),
    deny('D-GOLD-RESTRINGIDO', 'gold-restricted', true, 'No se publican en Gold columnas confidenciales, restringidas o identificadores directos.'),
    deny('D-USO-INDIRECTO', 'indirect-use', true, 'No se usa una columna en filtros, uniones, orden o agrupación fuera del alcance autorizado.'),
    deny('D-SOD', 'segregation-of-duties', true, 'Nadie aprueba su propia solicitud.'),
    deny('D-HOLD', 'legal-hold', true, 'Lo que está bajo conservación justificada no se suprime: la supresión se difiere.'),
  ];
}

export const POLICY_V1: PolicySet = deepFreeze({ version: 'v1', validFrom: 0, rules: rules(K_V1, false), differencing: { enabled: false, windowTicks: DIFF_WINDOW, maxHistory: DIFF_HISTORY } });

export const POLICY_V2: PolicySet = deepFreeze({ version: 'v2', validFrom: 25, rules: rules(K_V2, true), differencing: { enabled: true, windowTicks: DIFF_WINDOW, maxHistory: DIFF_HISTORY } });

export const POLICIES: readonly PolicySet[] = deepFreeze([POLICY_V1, POLICY_V2]);
