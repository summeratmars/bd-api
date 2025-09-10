import bcrypt from 'bcrypt';

const passwordPlano = 'TuPasswordSeguro123';  // CAMBIA ESTO
const rondas = 10;

try {
  const hash = await bcrypt.hash(passwordPlano, rondas);
  console.log('Hash bcrypt:\n', hash);
} catch (e) {
  console.error(e);
}