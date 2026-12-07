# Fuentes y conectores

Empresa ficticia de comercio electrónico. **Todos los conectores son simulados en memoria**: no hay conexiones,
credenciales ni motores reales. El rótulo del motor («PostgreSQL (simulado)») describe el tipo de sistema que se imita.

| Fuente | Tipo | Tabla | Columnas | Capacidades | Notas |
|---|---|---|---|---|---|
| Tienda en línea (`ecommerce`) | PostgreSQL (simulado) | `orders` | order_id, customer_id, amount, channel, created_at | filtro (todos los operadores), proyección, agregación, join | Fuente A: T001–T003 |
| ERP (`erp`) | ERP con interfaz SQL (simulado) | `facturas` | id_txn, cliente, valor, sucursal, fecha | filtro, proyección; **no** agrega ni hace joins | Fuente B: T004–T006; esquema con otros nombres |
| CRM (`crm`) | API de objetos (simulada) | `customers` | customer_id, city, name, email | filtro **solo por igualdad**, proyección | C01–C04; name y email son datos personales |
| API REST de segmentos (`segments`) | REST JSON (simulada) | `segments` | customer_id, segment | filtro por igualdad; **no** proyecta | Fuente complementaria para variantes; no altera el escenario base |
| Data warehouse (`dwh`) | Almacén columnar (simulado) | `fact_sales`, `dim_customer` | modelo canónico | todas | Se llena con la carga de la integración |

## Modelo canónico

La consulta declara para cada tabla la correspondencia columna canónica → columna de la fuente
(`tx_id ← order_id | id_txn`, `customer_id ← customer_id | cliente`, `amount ← amount | valor`). El operador Project
la aplica en origen (si se delega) o en el motor.

## Modelo de transferencia y latencia (supuestos declarados)

- Bytes de una fila transferida = `rowBytes × columnas transferidas / columnas de la tabla` (proporcional;
  sin compresión, índices, metadatos ni sobrecarga de protocolo).
- Scan en origen: `connectMs + filas × perRowMs` (× factor de carga). Transferencia: `netLatencyMs + bytes / bytesPerMs`.
  Operadores del motor o del DWH: `filas × engineRowMs`.
- Valores por defecto en `DEFAULT_COST` (`execute.ts`) y en cada fuente (`catalog.ts`).
