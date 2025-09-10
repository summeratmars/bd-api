import { Router } from 'express';
import { login, debugToken } from '../controllers/auth.controller.js'; // Asegúrate de que exista debugToken si lo usas
import { auth } from '../middleware/auth.js';

const router = Router();

// Login público
router.post('/login', login);

// (Opcional) Endpoint para verificar que el token funciona y ver quién eres
// Ejemplo de uso: GET /auth/me con Header Authorization: Bearer <token>
router.get('/me', auth(), (req, res) => {
  res.json({
    ok: true,
    usuario: {
      uuid_usuario: req.user.uuid_usuario,
      username: req.user.username,
      rol: req.user.rol
    }
  });
});

// (Opcional) sólo expone debugToken si activas variable de entorno
if (process.env.ENABLE_DEBUG_TOKEN === '1') {
  router.get('/debug-token', debugToken);
}

export default router;