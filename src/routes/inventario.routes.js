import { Router } from 'express';
import { ajusteInventario } from '../controllers/inventario.controller.js';
import { auth } from '../middleware/auth.js';

const router = Router();
router.post('/ajuste', auth, ajusteInventario);
export default router;