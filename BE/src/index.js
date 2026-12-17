import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import apiRouter from './routes/api.js';
import { registerSocketHandlers } from './socket/handlers.js';

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:4200';
const corsOrigins = CORS_ORIGIN.includes(',')
  ? CORS_ORIGIN.split(',').map((o) => o.trim())
  : CORS_ORIGIN;

const app = express();
const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: corsOrigins,
    methods: ['GET', 'POST'],
  },
});

app.use(cors({ origin: corsOrigins }));
app.use(express.json());
app.use('/api', apiRouter);

registerSocketHandlers(io);

httpServer.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Porta ${PORT} già in uso. Termina l'altro processo o usa: $env:PORT=3001`);
    process.exit(1);
  }
  throw err;
});

httpServer.listen(PORT, HOST, () => {
  console.log(`Tombola BE in ascolto su http://${HOST}:${PORT}`);
  console.log(`WebSocket attivo | CORS: ${CORS_ORIGIN}`);
});
