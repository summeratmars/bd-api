import bcrypt from 'bcrypt';
const pwd = 'TU_PASSWORD_API';
const hash = await bcrypt.hash(pwd, 10);
console.log(hash);