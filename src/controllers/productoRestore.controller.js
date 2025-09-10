import { safeQuery, getConnection } from '../config/db.js';

/**
 * Endpoint para restaurar un producto desde la auditoría.
 *
 * Body:
 *  - { "id_audit": 123 }
 *    o
 *  - { "uuid_producto": "..." }
 *
 * Opcionales:
 *  - force (no implementado para sobreescribir, sólo placeholder)
 *  - skipIfExists: true => si ya existe, responde ok:false
 *  - includeMovimientos: true / false (si omites, toma lo que haya en snapshot)
 *  - notes: texto (si agregaste restore_notes en auditoría)
 */
export async function restoreProducto(req, res) {
  const {
    id_audit,
    uuid_producto,
    force = false,
    skipIfExists = false,
    includeMovimientos,
    notes
  } = req.body || {};

  if (!id_audit && !uuid_producto) {
    return res.status(400).json({ error: 'Debe enviar id_audit o uuid_producto' });
  }

  try {
    // 1. Buscar registro de auditoría
    let auditRows;
    if (id_audit) {
      auditRows = await safeQuery(
        'SELECT * FROM producto_delete_audit WHERE id_audit=? LIMIT 1',
        [id_audit]
      );
    } else {
      auditRows = await safeQuery(
        'SELECT * FROM producto_delete_audit WHERE uuid_producto=? ORDER BY id_audit DESC LIMIT 1',
        [uuid_producto]
      );
    }

    if (!auditRows.length) {
      return res.status(404).json({ error: 'Registro de auditoría no encontrado' });
    }

    const audit = auditRows[0];

    // 2. Parsear snapshot
    let snapshot;
    try {
      snapshot = JSON.parse(audit.snapshot);
    } catch (e) {
      return res.status(500).json({ error: 'Snapshot corrupto (JSON inválido)' });
    }

    if (!snapshot || !snapshot.producto) {
      return res.status(500).json({ error: 'Snapshot incompleto: falta producto' });
    }

    const prodData = snapshot.producto;

    // 3. Verificar si el producto ya existe
    const dupRows = await safeQuery(
      'SELECT uuid_producto, cbarras FROM producto WHERE uuid_producto=? OR cbarras=? LIMIT 1',
      [prodData.uuid_producto, prodData.cbarras]
    );
    if (dupRows.length) {
      if (skipIfExists) {
        return res.json({
          ok: false,
          reason: 'Producto ya existe',
          existente: dupRows[0]
        });
      }
      if (!force) {
        return res.status(409).json({
          error: 'Ya existe producto con ese uuid o cbarras (use skipIfExists:true)'
        });
      }
      // No implementado forzar sobreescritura
      return res.status(501).json({
        error: 'force=true aún no implementado para sobreescritura segura'
      });
    }

    // 4. Validar campos mínimos
    const required = ['uuid_producto', 'cbarras', 'nombre_producto'];
    const missing = required.filter(k => !prodData[k]);
    if (missing.length) {
      return res.status(500).json({ error: 'Snapshot incompleto (faltan campos)', missing });
    }

    // 5. Transacción
    const conn = await getConnection();
    try {
      await conn.beginTransaction();

      // Filtra columnas permitidas (ajusta a tu esquema real)
      const allowedProductoCols = [
        'uuid_producto','cbarras','nombre_producto','descripcion','precio',
        'costo','uuid_categoria','uuid_marca','f_alta','f_update','iva','unidad_medida'
      ];
      const entries = Object.entries(prodData)
        .filter(([k]) => allowedProductoCols.includes(k));

      const cols = entries.map(([k]) => k);
      const vals = entries.map(([, v]) => v ?? null);
      if (!cols.length) {
        throw new Error('No hay columnas válidas para insertar producto');
      }

      const sqlInsert = `INSERT INTO producto (${cols.join(',')}) VALUES (${cols.map(()=>'?').join(',')})`;
      await conn.query(sqlInsert, vals);

      const detalles = {
        producto_stock: 0,
        producto_sucursal: 0,
        historia_precios: 0,
        movimientos: 0
      };

      // Helper genérico
      async function bulkInsert(table, rows, allowed) {
        if (!rows || !rows.length) return 0;
        const filteredRows = rows.map(r => {
            const obj = {};
            allowed.forEach(c => {
              if (r.hasOwnProperty(c)) obj[c] = r[c];
            });
            // Asegura uuid_producto
            obj.uuid_producto = prodData.uuid_producto;
            return obj;
        });
        if (!filteredRows.length) return 0;
        const cols2 = Object.keys(filteredRows[0]);
        if (!cols2.length) return 0;

        const allValues = [];
        const groups = filteredRows.map(r => {
          const one = cols2.map(c => r[c] ?? null);
          allValues.push(...one);
          return '(' + cols2.map(()=>'?').join(',') + ')';
        });
        const sql = `INSERT INTO ${table} (${cols2.join(',')}) VALUES ${groups.join(',')}`;
        await conn.query(sql, allValues);
        return filteredRows.length;
      }

      // producto_stock
      if (Array.isArray(snapshot.producto_stock)) {
        detalles.producto_stock = await bulkInsert(
          'producto_stock',
          snapshot.producto_stock,
          ['stock','uuid_sucursal','minimo','maximo','lote','caducidad']
        );
      }

      // producto_sucursal
      if (Array.isArray(snapshot.producto_sucursal)) {
        detalles.producto_sucursal = await bulkInsert(
          'producto_sucursal',
          snapshot.producto_sucursal,
          ['uuid_sucursal','activo','visible','precio_sucursal','oferta','oferta_inicio','oferta_fin']
        );
      }

      // historia_precios
      if (Array.isArray(snapshot.historia_precios)) {
        detalles.historia_precios = await bulkInsert(
          'historia_precios',
          snapshot.historia_precios,
          ['precio_anterior','precio_nuevo','motivo','fecha_cambio','uuid_usuario']
        );
      }

      // movimientos (condicional)
      if (Array.isArray(snapshot.movimientos) &&
          (includeMovimientos === true || includeMovimientos === undefined)) {
        detalles.movimientos = await bulkInsert(
          'movimientos',
          snapshot.movimientos,
          ['uuid_mov','tipo','cantidad','fecha','uuid_usuario','referencia','nota']
        );
      }

      // Marcar auditoría como restaurada (si existen columnas)
      try {
        await conn.query(
          'UPDATE producto_delete_audit SET restored_at=NOW(), restored_by=?, restore_notes=? WHERE id_audit=?',
          [req.user?.uuid_usuario || null, notes || null, audit.id_audit]
        );
      } catch {
        // Ignorar si no existen las columnas
      }

      await conn.commit();

      return res.json({
        ok: true,
        from_audit: audit.id_audit,
        restaurado: {
          uuid_producto: prodData.uuid_producto,
          cbarras: prodData.cbarras,
          nombre_producto: prodData.nombre_producto
        },
        detalles
      });

    } catch (txErr) {
      try { await conn.rollback(); } catch {}
      console.error('[RESTORE] Rollback por error:', txErr);
      return res.status(500).json({ error: 'Error restaurando (rollback aplicado)' });
    } finally {
      if (conn) conn.release();
    }

  } catch (e) {
    console.error('[RESTORE] Error general:', e);
    return res.status(500).json({ error: 'Error interno restore' });
  }
}