import fetch from 'node-fetch'; // si Node <18 instala node-fetch
const token = '55752517425620971691';

const body = {
  cbarras: '7891000000700',
  hard: true,
  confirm: true,
  reason: 'Duplicado',
  preserve_movimientos: false
};

fetch('http://localhost:3000/producto-admin/eliminar', {
  method: 'DELETE',
  headers: {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json'
  },
  body: JSON.stringify(body)
})
.then(r => r.json().then(j => ({ status: r.status, json: j })))
.then(out => console.log(out))
.catch(console.error);