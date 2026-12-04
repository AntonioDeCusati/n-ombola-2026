# Tombola — Backend

API REST + WebSocket (Socket.io) per il gioco della tombola.

## Avvio

```bash
cd BE
npm install
npm run dev
```

Server su `http://localhost:3000`

## Variabili ambiente

| Variabile     | Default                  | Descrizione        |
|---------------|--------------------------|--------------------|
| `PORT`        | `3000`                   | Porta HTTP/WS      |
| `CORS_ORIGIN` | `http://localhost:4200`  | Origin Angular FE  |

## API REST

| Metodo | Endpoint              | Descrizione                    |
|--------|-----------------------|--------------------------------|
| GET    | `/api/health`         | Health check                   |
| GET    | `/api/win-types`      | Tipi vincita supportati        |
| GET    | `/api/rooms/:roomId`  | Stato stanza (snapshot)        |

## Eventi WebSocket

### Banco → Server

| Evento                  | Payload                          | Risposta ack        |
|-------------------------|----------------------------------|---------------------|
| `bank:create-room`      | —                                | `{ room }`          |
| `bank:rejoin-room`      | `{ roomId }`                     | `{ room }`          |
| `bank:close-room`       | `{ roomId }`                     | `{}` (solo il banco della stanza) |
| `bank:start-game`       | `{ roomId }`                     | `{ room }`          |
| `bank:extract-number`   | `{ roomId }`                     | `{ number, ... }`   |
| `bank:confirm-win`      | `{ roomId }`                     | `{ claim, room }`   |
| `bank:reject-win`       | `{ roomId }`                     | `{ room }`          |

### Giocatore → Server

| Evento               | Payload                                      | Risposta ack              |
|----------------------|----------------------------------------------|---------------------------|
| `player:join-room`   | `{ roomId, playerName, playerId? }`          | `{ room, cartella, playerId }` |
| `player:claim-win`   | `{ roomId, playerId, winType }`              | `{ claim, room }`         |

### Server → Client (broadcast stanza)

| Evento                   | Payload                                      |
|--------------------------|----------------------------------------------|
| `game:started`           | `{ room }`                                   |
| `game:number-extracted`  | `{ number, extractedNumbers, totalExtracted }` |
| `game:win-claimed`       | `{ claim, room }`                            |
| `game:win-confirmed`     | `{ claim, room }`                            |
| `game:win-rejected`      | `{ rejected, room }`                         |
| `game:finished`          | `{ room }`                                   |
| `room:player-joined`     | `{ player, room }`                           |
| `room:player-left`       | `{ playerId, room }`                         |
| `room:player-connection-changed` | `{ playerId, connected, room }`      |
| `room:closed`            | `{ roomId }`                                 |
| `bank:disconnected`      | `{ room }`                                   |

## Regole di gioco

- **Cartelle illimitate**: ogni giocatore riceve una cartella generata all'ingresso (3×9, 15 numeri, regole ufficiali), unica nella stanza
- **Codice stanza**: 4 cifre univoche
- **Pausa tra estrazioni**: 2 secondi (`debounceMs` nella stanza; il Banco la mostra come conto alla rovescia)
- **Vincite**: ambo (2), terna (3), quaterna (4), cinquina (5), tombola (15 numeri)
- Reclamo vincita → stato `paused` → banco conferma/rifiuta
- Una vincita alla volta: finché è in attesa, gli altri reclami ricevono `PENDING_WIN`
- Tombola confermata → partita `finished`
- Disconnessioni: i client rientrano da soli alla riconnessione. In lobby un giocatore assente da 2 minuti viene rimosso; a partita iniziata conserva la cartella

## Struttura

```
BE/
├── src/
│   ├── routes/api.js           # REST endpoints
│   ├── services/
│   │   ├── cartellaService.js   # generazione cartelle
│   │   ├── roomService.js
│   │   └── winValidator.js
│   ├── socket/handlers.js      # WebSocket handlers
│   └── index.js
└── package.json
```
