// Avvia BE e FE per giocare dai telefoni sulla stessa rete.
// Il browser si apre sull'indirizzo LAN del PC: il QR usa quell'indirizzo.
// Se l'indirizzo scelto è sbagliato (es. VPN attiva): $env:LAN_IP="192.168.1.10"
import { createSocket } from 'node:dgram';
import concurrently from 'concurrently';

/** L'indirizzo dell'interfaccia verso il gateway. La connect UDP non invia nulla. */
function detectLanIp() {
  return new Promise((resolve, reject) => {
    const socket = createSocket('udp4');
    socket.once('error', reject);
    socket.connect(53, '192.0.2.1', () => {
      const { address } = socket.address();
      socket.close();
      resolve(address);
    });
  });
}

const ip = process.env.LAN_IP || (await detectLanIp().catch(() => null));

if (!ip) {
  console.error('Nessuna rete trovata: collega il PC alla rete usata dai telefoni.');
  process.exit(1);
}

// Eventuali argomenti in più vanno a `ng serve` (es. --port 4300).
const feArgs = ['--host', ip, '--open', ...process.argv.slice(2)].join(' ');

console.log(`\nIndirizzo per banco e giocatori: http://${ip}:4200\n`);

const { result } = concurrently(
  [
    // Senza --watch: un riavvio del backend cancellerebbe la partita in corso.
    { name: 'BE', command: 'npm start --prefix BE', prefixColor: 'green' },
    { name: 'FE', command: `npm start --prefix FE -- ${feArgs}`, prefixColor: 'magenta' },
  ],
  { killOthersOn: ['failure', 'success'] },
);

result.catch(() => process.exit(1));
