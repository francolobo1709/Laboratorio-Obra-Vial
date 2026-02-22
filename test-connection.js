// Test simple de conectividad
const https = require('https');

console.log('🔍 Probando conectividad con Telegram...\n');

const options = {
  hostname: 'api.telegram.org',
  port: 443,
  path: '/',
  method: 'GET',
  timeout: 10000
};

const req = https.request(options, (res) => {
  console.log('✅ CONEXIÓN EXITOSA');
  console.log(`Status: ${res.statusCode}`);
  console.log('Telegram es accesible desde tu red');
});

req.on('error', (err) => {
  console.error('❌ ERROR DE CONEXIÓN:');
  console.error(`Código: ${err.code}`);
  console.error(`Mensaje: ${err.message}`);
  console.log('\n💡 Posibles causas:');
  console.log('   - Firewall de Windows bloqueando Node.js');
  console.log('   - ISP/Proveedor bloqueando Telegram');
  console.log('   - Proxy de red requerido');
  console.log('   - Problema de DNS');
});

req.on('timeout', () => {
  console.error('❌ TIMEOUT - No se pudo conectar en 10 segundos');
  req.destroy();
});

req.end();
