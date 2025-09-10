const res = await fetch('http://localhost:3000/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin_api', password: 'Amoethan1' })
});
console.log('Status:', res.status);
console.log(await res.text());