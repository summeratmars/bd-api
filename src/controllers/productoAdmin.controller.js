import { v4 as uuidv4 } from 'uuid';
import pool from '../db/pool.js';

// Ajusta estos UUID por los definitivos que decidiste usar.
const DEFAULT_UUID_CATEGORIA = '05663c38-4a83-4c84-851d-b6629cede67f'; // REFRESCOS (elige la correcta)
const DEFAULT_UUID_DEPARTAMENTO = '5f65c7ae-4a4e-400c-9389-12092f0884ba'; // BEBIDAS
const DEFAULT_UUID_SUCURSAL = '22C8131D-4431-4E9A-AA04-ED188217C549';

// === Opción A: estricto. Si el token no trae uuid_usuario se lanza error. ===
function obtenerUUIDUsuario(req) {
  if (!req.user || !req.user.uuid_usuario) {
    throw new Error('TOKEN_SIN_UUID_USUARIO');
  }
  return req.user.uuid_usuario;
}

/**
 * Crear producto (con puntos_lealtad MANUAL obligatorios)
 * Body esperado (ejemplo):
 * {
 *   "cbarras":"7891000000900",
 *   "nombre_producto":"AGUA 600ML",
 *   "precio_compra":8.5,
 *   "precio_venta":12,
 *   "existencia_inicial":24,
 *   "uuid_proveedor":"d0a588e2-3ede-4e62-a7de-3f073f992ba9",
 *   "uuid_departamento":"5f65c7ae-4a4e-400c-9389-12092f0884ba",
 *   "uuid_categoria":"05663c38-4a83-4c84-851d-b6629cede67f",
 *   "puntos_lealtad":4.68
 * }
 */
export async function crearProducto(req, res) {
  const {
    cbarras,
    nombre_producto,
    precio_compra,
    precio_venta,
    existencia_inicial = 0,
    uuid_proveedor,
    uuid_categoria,
    uuid_departamento,
    clave_unidad = 'H87',
    puntos_lealtad // OBLIGATORIO MANUAL
  } = req.body;

  // Validación básica campos obligatorios
  if (!cbarras || !nombre_producto || precio_venta == null || !uuid_proveedor) {
    return res.status(400).json({ error: 'Faltan campos obligatorios (cbarras, nombre_producto, precio_venta, uuid_proveedor)' });
  }

  // puntos_lealtad obligatorio (definición tuya)
  if (puntos_lealtad === undefined || puntos_lealtad === null) {
    return res.status(400).json({ error: 'puntos_lealtad es requerido y debe ser numérico >= 0' });
  }

  const dPuntosLealtad = Number(puntos_lealtad);
  if (Number.isNaN(dPuntosLealtad) || dPuntosLealtad < 0) {
    return res.status(400).json({ error: 'puntos_lealtad inválido (debe ser número >= 0)' });
  }

  const categoria = uuid_categoria || DEFAULT_UUID_CATEGORIA;
  const departamento = uuid_departamento || DEFAULT_UUID_DEPARTAMENTO;
  const sucursal = DEFAULT_UUID_SUCURSAL;
  const dPrecioCompra = Number(precio_compra) || 0;
  const dPrecioVenta1 = Number(precio_venta);

  // Validación de precio
  if (Number.isNaN(dPrecioVenta1) || dPrecioVenta1 <= 0) {
    return res.status(400).json({ error: 'precio_venta debe ser numérico > 0' });
  }
  if (Number.isNaN(dPrecioCompra) || dPrecioCompra < 0) {
    return res.status(400).json({ error: 'precio_compra inválido (numérico >= 0)' });
  }
  if (Number.isNaN(Number(existencia_inicial)) || Number(existencia_inicial) < 0) {
    return res.status(400).json({ error: 'existencia_inicial inválida (numérico >= 0)' });
  }

  let uuid_usuario_creador;
  try {
    uuid_usuario_creador = obtenerUUIDUsuario(req);
  } catch (e) {
    if (e.message === 'TOKEN_SIN_UUID_USUARIO') {
      return res.status(400).json({ error: 'Token antiguo sin uuid_usuario. Vuelva a iniciar sesión con credenciales actualizadas.' });
    }
    return res.status(500).json({ error: 'Error interno (usuario)' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Validar proveedor
    const [provRows] = await conn.query(
      'SELECT 1 FROM proveedor WHERE uuid_proveedor=? LIMIT 1',
      [uuid_proveedor]
    );
    if (provRows.length === 0) {
      await conn.rollback();
      return res.status(400).json({ error: 'Proveedor no existe' });
    }

    // Validar duplicado cbarras
    const [dup] = await conn.query('SELECT 1 FROM producto WHERE cbarras=? LIMIT 1', [cbarras]);
    if (dup.length > 0) {
      await conn.rollback();
      return res.status(409).json({ error: 'Código de barras ya existe' });
    }

    // Obtener uuid_empresa desde sucursal
    const [sucRows] = await conn.query(
      'SELECT uuid_empresa FROM sucursal WHERE uuid_sucursal=? LIMIT 1',
      [sucursal]
    );
    if (sucRows.length === 0) {
      await conn.rollback();
      return res.status(400).json({ error: 'Sucursal no encontrada (config)' });
    }
    const uuid_empresa = sucRows[0].uuid_empresa;

    const uuid_producto = uuidv4();

    // Insert producto (con puntos_lealtad manual)
    await conn.query(
      `INSERT INTO producto
       (cbarras, codigo_sat, nombre_producto, clave_unidad,
        inventario_min, dInvMax, puntos_lealtad,
        tipo_factor_iva, tasa_cuota_iva, tipo_factor_ieps, tasa_cuota_ieps,
        is_inventory, is_granel, bIsInsumo, is_kit, impuesto_incluido,
        pedir_cedula, pedir_info_adicional, isCaducidadLote, is_active,
        uuid_categoria, uuid_departamento, uuid_producto, uuid_proveedor, sync)
       VALUES (?,?,?,?, ?,?,?, ?,?,?, ?,?,?,?,?, ?,?,?, ?,?, ?,?,?, ?,0)`,
      [
        cbarras,
        '01010101',
        nombre_producto,
        clave_unidad,
        0, 0, dPuntosLealtad,
        'N/A', 0, 'N/A', 0,
        1, 0, 0, 0, 1,
        0, 0, 0, 1,
        categoria, departamento, uuid_producto, uuid_proveedor
      ]
    );

    // Insert producto_stock
    await conn.query(
      `INSERT INTO producto_stock
       (uuid_producto, existencia, precio_compra, precio_venta, cbarras)
       VALUES (?,?,?,?,?)`,
      [uuid_producto, existencia_inicial, dPrecioCompra, dPrecioVenta1, cbarras]
    );

    // Insert producto_sucursal
    const uuid_producto_sucursal = uuidv4();
    await conn.query(
      `INSERT INTO producto_sucursal
       (existencia, precio_compra, precio_venta,
        dCantMinPP2, precio_venta2, dCantMinPP3, precio_venta3,
        dCantMinPP4, precio_venta4, dCantMinPP5, precio_venta5,
        dCantMinPP6, precio_venta6, dCantMinPP7, precio_venta7,
        dCantMinPP8, precio_venta8, dCantMinPP9, precio_venta9,
        dCantMinPP10, precio_venta10,
        dInvMin, dInvMax, bIsDescuentoFactible, comentarios,
        f_update, bIsPromocion, iPeriodicidad, iDiasPlazo, dPorcIntServPeriodico,
        is_active, uuid_sucursal, uuid_producto, uuid_producto_sucursal, sync)
       VALUES (?,?,?,?, ?,?,?, ?,?,?, ?,?,?, ?,?,?, ?,?,?, ?,?,?, ?,?,?, NOW(),0,NULL,NULL,0, 1,?,?,?,0)`,
      [
        existencia_inicial, dPrecioCompra, dPrecioVenta1,
        0,0,0,0,
        0,0,0,0,
        0,0,0,0,
        0,0,0,0,
        0,0,
        0,0,1,'-',
        sucursal, uuid_producto, uuid_producto_sucursal
      ]
    );

    // Insert historia_precios
    const uuid_historia_precios = uuidv4();
    const preciosJSON = JSON.stringify({
      dPrecioCompra: dPrecioCompra,
      dPrecioVenta1: dPrecioVenta1,
      dPrecioVenta2: 0.0,
      dPrecioVenta3: 0.0,
      dPrecioVenta4: 0.0,
      dPrecioVenta5: 0.0,
      dPrecioVenta6: 0.0,
      dPrecioVenta7: 0.0,
      dPrecioVenta8: 0.0,
      dPrecioVenta9: 0.0,
      dPrecioVenta10: 0.0
    });

    await conn.query(
      `INSERT INTO historia_precios
       (precios, uuid_historia_precios, uuid_producto_sucursal,
        vUUIDSucursal, vUUIDEmpresa, uuid_usuario, sync)
       VALUES (?,?,?,?,?,?,0)`,
      [
        preciosJSON,
        uuid_historia_precios,
        uuid_producto_sucursal,
        sucursal,
        uuid_empresa,
        uuid_usuario_creador
      ]
    );

    // Movimiento ENTRADA
    if (existencia_inicial > 0) {
      await conn.query(
        `INSERT INTO movimientos_api
         (uuid_producto, tipo, delta, existencia_antes, existencia_despues, precio_compra, precio_venta, nota)
         VALUES (?,?,?,?,?,?,?,?)`,
        [
          uuid_producto,
          'ENTRADA',
          existencia_inicial,
          0,
          existencia_inicial,
          dPrecioCompra,
          dPrecioVenta1,
          'Alta inicial producto'
        ]
      );
    }

    await conn.commit();
    return res.status(201).json({
      ok: true,
      producto: {
        uuid_producto,
        uuid_producto_sucursal,
        uuid_historia_precios,
        cbarras,
        nombre_producto,
        precio_venta: dPrecioVenta1,
        precio_compra: dPrecioCompra,
        puntos_lealtad: dPuntosLealtad,
        existencia_inicial,
        uuid_departamento: departamento,
        uuid_categoria: categoria,
        uuid_sucursal: sucursal
      }
    });
  } catch (e) {
    console.error('crearProducto error:', e);
    await conn.rollback();
    if (e.message === 'TOKEN_SIN_UUID_USUARIO') {
      return res.status(400).json({ error: 'Token sin uuid_usuario. Reautentíquese.' });
    }
    return res.status(500).json({ error: 'Error interno' });
  } finally {
    conn.release();
  }
}

/**
 * (Opcional) Actualizar sólo puntos de lealtad.
 * PATCH /producto-admin/puntos
 * Body: { cbarras: "...", puntos_lealtad: 5.5 }
 */
export async function updatePuntosLealtad(req, res) {
  const { cbarras, puntos_lealtad } = req.body;
  if (!cbarras || puntos_lealtad === undefined || puntos_lealtad === null) {
    return res.status(400).json({ error: 'cbarras y puntos_lealtad son requeridos' });
  }
  const dPuntos = Number(puntos_lealtad);
  if (Number.isNaN(dPuntos) || dPuntos < 0) {
    return res.status(400).json({ error: 'puntos_lealtad inválido (>=0)' });
  }

  let uuid_usuario;
  try {
    uuid_usuario = obtenerUUIDUsuario(req);
  } catch (e) {
    if (e.message === 'TOKEN_SIN_UUID_USUARIO') {
      return res.status(400).json({ error: 'Token sin uuid_usuario. Reautentíquese.' });
    }
    return res.status(500).json({ error: 'Error interno (usuario)' });
  }

  const conn = await pool.getConnection();
  try {
    const [prod] = await conn.query(
      'SELECT uuid_producto, puntos_lealtad FROM producto WHERE cbarras=? LIMIT 1',
      [cbarras]
    );
    if (prod.length === 0) {
      conn.release();
      return res.status(404).json({ error: 'Producto no encontrado' });
    }

    await conn.query(
      'UPDATE producto SET puntos_lealtad=?, f_update=NOW() WHERE cbarras=?',
      [dPuntos, cbarras]
    );

    // (Opcional) registrar movimiento o auditoría de cambio de puntos (no implementado)
    // Puedes crear una tabla movimientos_puntos si requieres rastreo.

    return res.json({
      ok: true,
      cbarras,
      puntos_lealtad_antes: prod[0].puntos_lealtad,
      puntos_lealtad_despues: dPuntos,
      uuid_usuario
    });
  } catch (e) {
    console.error('updatePuntosLealtad error:', e);
    return res.status(500).json({ error: 'Error interno' });
  } finally {
    conn.release();
  }
}
export async function eliminarProductoHard(req, res) {
  const {
    cbarras,
    uuid_producto,
    hard,
    confirm,
    reason,
    preserve_movimientos = false
  } = req.body || {};

  if (!hard || !confirm) {
    return res.status(400).json({ error: 'Debes enviar hard:true y confirm:true para proceder.' });
  }

  if (!cbarras && !uuid_producto) {
    return res.status(400).json({ error: 'Proporciona cbarras o uuid_producto.' });
  }

  if (process.env.ALLOW_HARD_DELETE !== '1') {
    return res.status(403).json({ error: 'Hard delete deshabilitado por configuración (ALLOW_HARD_DELETE no es 1).' });
  }

  let uuid_usuario;
  try {
    uuid_usuario = obtenerUUIDUsuario(req); // Estricto
  } catch (e) {
    if (e.message === 'TOKEN_SIN_UUID_USUARIO') {
      return res.status(400).json({ error: 'Token sin uuid_usuario. Reautentíquese.' });
    }
    return res.status(500).json({ error: 'Error interno (usuario).' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 1. Localizar producto
    let sqlWhere = '';
    const params = [];
    if (uuid_producto) {
      sqlWhere = 'p.uuid_producto = ?';
      params.push(uuid_producto);
    } else {
      sqlWhere = 'p.cbarras = ?';
      params.push(cbarras);
    }

    const [prodRows] = await conn.query(
      `SELECT * FROM producto p WHERE ${sqlWhere} LIMIT 1 FOR UPDATE`,
      params
    );
    if (prodRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Producto no encontrado.' });
    }
    const product = prodRows[0];
    const targetUUID = product.uuid_producto;

    // 2. Recoger dependencias
    const [stockRows] = await conn.query(
      'SELECT * FROM producto_stock WHERE uuid_producto=?',
      [targetUUID]
    );
    const [psuRows] = await conn.query(
      'SELECT * FROM producto_sucursal WHERE uuid_producto=?',
      [targetUUID]
    );

    // uuid_producto_sucursal(s) para historia_precios
    const psuIds = psuRows.map(r => r.uuid_producto_sucursal);
    let historia = [];
    if (psuIds.length > 0) {
      const [histRows] = await conn.query(
        `SELECT * FROM historia_precios WHERE uuid_producto_sucursal IN (${psuIds.map(()=>'?').join(',')})`,
        psuIds
      );
      historia = histRows;
    }

    let movimientos = [];
    let movimientosCount = 0;
    if (!preserve_movimientos) {
      const [movRows] = await conn.query(
        'SELECT * FROM movimientos_api WHERE uuid_producto=?',
        [targetUUID]
      );
      movimientos = movRows;
      movimientosCount = movRows.length;
    } else {
      const [movCnt] = await conn.query(
        'SELECT COUNT(*) AS c FROM movimientos_api WHERE uuid_producto=?',
        [targetUUID]
      );
      movimientosCount = movCnt[0].c;
    }

    // (En el futuro podrías verificar ventas aquí y bloquear)
    // if (ventasReferencias > 0 && !force) { ... }

    // 3. Snapshot JSON
    const snapshotObj = {
      producto: product,
      producto_stock: stockRows,
      producto_sucursal: psuRows,
      historia_precios: historia,
      movimientos_api: preserve_movimientos ? { preserved: true, count: movimientosCount } : movimientos,
      meta: {
        deleted_at: new Date().toISOString(),
        reason: reason || null,
        preserve_movimientos
      }
    };
    const snapshotJson = JSON.stringify(snapshotObj);

    // 4. Insert auditoría
    await conn.query(
      `INSERT INTO producto_delete_audit
       (uuid_producto, cbarras, nombre_producto, snapshot, uuid_usuario, reason, hard_mode, preserve_movimientos)
       VALUES (?,?,?,?,?,?,1,?)`,
      [
        targetUUID,
        product.cbarras,
        product.nombre_producto,
        snapshotJson,
        uuid_usuario,
        reason || null,
        preserve_movimientos ? 1 : 0
      ]
    );

    // 5. Borrar en orden (hijos -> padre)

    // historia_precios
    if (psuIds.length > 0) {
      await conn.query(
        `DELETE FROM historia_precios WHERE uuid_producto_sucursal IN (${psuIds.map(()=>'?').join(',')})`,
        psuIds
      );
    }

    // producto_sucursal
    await conn.query(
      'DELETE FROM producto_sucursal WHERE uuid_producto=?',
      [targetUUID]
    );

    // producto_stock
    await conn.query(
      'DELETE FROM producto_stock WHERE uuid_producto=?',
      [targetUUID]
    );

    // movimientos_api (solo si no se preservan)
    if (!preserve_movimientos) {
      await conn.query(
        'DELETE FROM movimientos_api WHERE uuid_producto=?',
        [targetUUID]
      );
    }

    // producto
    await conn.query(
      'DELETE FROM producto WHERE uuid_producto=?',
      [targetUUID]
    );

    await conn.commit();
    return res.json({
      ok: true,
      eliminado: {
        uuid_producto: targetUUID,
        cbarras: product.cbarras,
        nombre_producto: product.nombre_producto
      },
      preserve_movimientos,
      movimientos_borrados: preserve_movimientos ? 0 : movimientosCount
    });

  } catch (e) {
    console.error('eliminarProductoHard error:', e);
    await conn.rollback();
    return res.status(500).json({ error: 'Error interno eliminando producto.' });
  } finally {
    conn.release();
  }
}