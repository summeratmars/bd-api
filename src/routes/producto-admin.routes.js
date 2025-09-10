import { Router } from 'express';
import { auth } from '../middleware/auth.js';

import {
  crearProducto,
  updatePuntosLealtad,
  eliminarProductoHard
} from '../controllers/productoAdmin.controller.js';

import { restoreProducto } from '../controllers/productoRestore.controller.js';

const router = Router();

/**
 * Prefijo en server.js: /producto-admin
 *
 * Rutas:
 * POST   /producto-admin/crear
 * PATCH  /producto-admin/puntos
 * DELETE /producto-admin/eliminar
 * POST   /producto-admin/restore
 * GET    /producto-admin/__ping
 *
 * NOTA: El middleware auth es una FACTORY (debe invocarse: auth()).
 * Si quieres restringir restore sólo a admin y tu middleware soporta auth(['admin']),
 * cambia auth() por auth(['admin']).
 */

router.post('/crear', auth(), crearProducto);
router.patch('/puntos', auth(), updatePuntosLealtad);
router.delete('/eliminar', auth(), eliminarProductoHard);

// Restaurar producto desde auditoría
router.post('/restore', auth(['admin']), restoreProducto);

// Ping del módulo
router.get('/__ping', (req, res) => res.json({ modulo: 'producto-admin', ok: true }));

export default router;