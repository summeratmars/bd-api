import bcrypt from 'bcrypt';

const passwordPlano = 'TuPasswordSeguro123'; // CAMBIA ESTA CONTRASEÑA
const rondas = 10;

try {
  const hash = await bcrypt.hash(passwordPlano, rondas);
  console.log('Password:', passwordPlano);
  console.log('Hash bcrypt:\n' + hash);
} catch (e) {
  console.error('Error generando hash', e);
}