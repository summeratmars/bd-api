import { Router } from 'express';
import { listarProductosCtrl, obtenerProductoCtrl } from '../controllers/productos.controller.js';
import { auth } from '../middleware/auth.js';

const router = Router();
router.get('/', auth, listarProductosCtrl);
router.get('/:uuid_producto', auth, obtenerProductoCtrl);
export default router;