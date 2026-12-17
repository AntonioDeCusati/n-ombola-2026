import { Injectable, inject, NgZone, OnDestroy } from '@angular/core';
import { io, Socket } from 'socket.io-client';
import { Observable, Subject, defer, filter, map, startWith } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  Cartella,
  NumberExtractedEvent,
  PlayerConnectionChangedEvent,
  PlayerJoinedEvent,
  Room,
  SocketResponse,
  WinClaim,
  WinClaimedEvent,
  WinType,
} from '../models/tombola.models';
import {
  TieMessage,
  claimantsOf,
  decodeTie,
  encodeTie,
  readRoom,
  tieMessages,
  winningRow,
} from '../utils/tie';

const PENDING_MESSAGE = "Un'altra vincita è in attesa di verifica";

/** Ogni stanza ricevuta passa da `readRoom` prima di arrivare all'app. */
function withReadRoom<T extends { room?: Room }>(data: T): T {
  return data?.room ? { ...data, room: readRoom(data.room) } : data;
}

@Injectable({ providedIn: 'root' })
export class SocketService implements OnDestroy {
  private readonly ngZone = inject(NgZone);
  private socket: Socket | null = null;

  private readonly numberExtracted$ = new Subject<NumberExtractedEvent>();
  private readonly gameStarted$ = new Subject<{ room: Room }>();
  private readonly gameFinished$ = new Subject<{ room: Room }>();
  private readonly winClaimed$ = new Subject<WinClaimedEvent>();
  private readonly winConfirmed$ = new Subject<{ claim: WinClaim; winners: WinClaim[]; room: Room }>();
  private readonly winRejected$ = new Subject<{ rejected: WinClaim; room: Room }>();
  private readonly playerJoined$ = new Subject<PlayerJoinedEvent>();
  private readonly playerLeft$ = new Subject<{ playerId: string; room: Room }>();
  private readonly playerConnectionChanged$ = new Subject<PlayerConnectionChangedEvent>();
  private readonly bankDisconnected$ = new Subject<{ room: Room }>();
  private readonly roomClosed$ = new Subject<{ roomId: string }>();
  private readonly connectionChanged$ = new Subject<boolean>();

  connect(): void {
    if (this.socket) {
      // Il socket si riconnette da solo: crearne un secondo raddoppierebbe gli eventi.
      // Va riattivato solo se è stato chiuso (ad esempio dal server).
      if (!this.socket.active) this.socket.connect();
      return;
    }

    this.socket = io(environment.wsUrl, {
      path: environment.socketPath,
      transports: ['polling', 'websocket'],
      tryAllTransports: true,
      autoConnect: true,
    });

    this.socket.on('connect', () => {
      this.ngZone.run(() => this.connectionChanged$.next(true));
    });

    this.socket.on('disconnect', () => {
      this.ngZone.run(() => this.connectionChanged$.next(false));
    });

    this.registerEventForwarders();
  }

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = null;
  }

  ngOnDestroy(): void {
    this.disconnect();
  }

  isConnected(): boolean {
    return this.socket?.connected ?? false;
  }

  onConnectionChanged(): Observable<boolean> {
    return this.connectionChanged$.asObservable();
  }

  /**
   * Emette subito se il socket è già connesso, poi a ogni (ri)connessione.
   * Per il server ogni connessione è un client nuovo: qui si rientra nella stanza.
   */
  onConnected(): Observable<void> {
    return defer(() =>
      this.connectionChanged$.pipe(
        startWith(this.isConnected()),
        filter(Boolean),
        map(() => undefined),
      ),
    );
  }

  onNumberExtracted(): Observable<NumberExtractedEvent> {
    return this.numberExtracted$.asObservable();
  }

  onGameStarted(): Observable<{ room: Room }> {
    return this.gameStarted$.asObservable();
  }

  onGameFinished(): Observable<{ room: Room }> {
    return this.gameFinished$.asObservable();
  }

  onWinClaimed(): Observable<WinClaimedEvent> {
    return this.winClaimed$.asObservable();
  }

  onWinConfirmed(): Observable<{ claim: WinClaim; winners: WinClaim[]; room: Room }> {
    return this.winConfirmed$.asObservable();
  }

  onWinRejected(): Observable<{ rejected: WinClaim; room: Room }> {
    return this.winRejected$.asObservable();
  }

  onPlayerJoined(): Observable<PlayerJoinedEvent> {
    return this.playerJoined$.asObservable();
  }

  onPlayerLeft(): Observable<{ playerId: string; room: Room }> {
    return this.playerLeft$.asObservable();
  }

  onPlayerConnectionChanged(): Observable<PlayerConnectionChangedEvent> {
    return this.playerConnectionChanged$.asObservable();
  }

  onRoomClosed(): Observable<{ roomId: string }> {
    return this.roomClosed$.asObservable();
  }

  onBankDisconnected(): Observable<{ room: Room }> {
    return this.bankDisconnected$.asObservable();
  }

  createRoom(): Promise<SocketResponse> {
    return this.emitWithAck('bank:create-room');
  }

  rejoinBankRoom(roomId: string): Promise<SocketResponse> {
    return this.emitWithAck('bank:rejoin-room', { roomId });
  }

  closeRoom(roomId: string): Promise<SocketResponse> {
    return this.emitWithAck('bank:close-room', { roomId });
  }

  joinRoom(roomId: string, playerName: string, playerId?: string): Promise<SocketResponse> {
    return this.emitWithAck('player:join-room', { roomId, playerName, playerId });
  }

  startGame(roomId: string): Promise<SocketResponse> {
    return this.emitWithAck('bank:start-game', { roomId });
  }

  extractNumber(roomId: string): Promise<SocketResponse> {
    return this.emitWithAck('bank:extract-number', { roomId });
  }

  /** Se la stessa vincita è già in verifica, ci si aggiunge come pari merito. */
  async claimWin(
    roomId: string,
    playerId: string,
    winType: WinType,
    cartella: Cartella,
  ): Promise<SocketResponse> {
    const response = await this.emitWithAck('player:claim-win', { roomId, playerId, winType });

    return response.error === 'PENDING_WIN'
      ? this.joinClaim(roomId, playerId, winType, cartella)
      : response;
  }

  /** Il server registra solo chi ha chiamato per primo: `winnerIds` è la scelta del Banco. */
  async confirmWin(roomId: string, winnerIds: string[]): Promise<SocketResponse> {
    const claim = (await this.getRoomState(roomId)).room?.pendingWinClaim;
    const winners = claim?.claimants?.filter((c) => winnerIds.includes(c.playerId)) ?? [];

    // Se i vincitori non sono solo il primo, va detto a tutti prima della conferma:
    // a tombola assegnata il server non fa più entrare nessuno.
    if (claim && winners.length && (winners.length > 1 || winners[0].playerId !== claim.playerId)) {
      const sent = await this.sendTie(roomId, {
        kind: 'winners',
        type: claim.type,
        claimedAt: claim.claimedAt,
        winners: winners.map(({ playerId, playerName, row }) => ({ playerId, playerName, row })),
      });

      if (!sent) {
        return { success: false, error: 'TIE_NOT_SENT' };
      }
    }

    const response = await this.emitWithAck('bank:confirm-win', { roomId });
    const type = response.claim?.type;
    const confirmed = response.room?.claimedWins.filter((win) => win.type === type) ?? [];

    return confirmed.length
      ? { ...response, claim: confirmed[0], winners: confirmed }
      : response;
  }

  rejectWin(roomId: string): Promise<SocketResponse> {
    return this.emitWithAck('bank:reject-win', { roomId });
  }

  getRoomState(roomId: string): Promise<SocketResponse> {
    return this.emitWithAck('room:get-state', { roomId });
  }

  private registerEventForwarders(): void {
    const on = <T>(event: string, handler: (data: T) => void) => {
      this.socket?.on(event, (data: T) => {
        this.ngZone.run(() => handler(data));
      });
    };

    const forward = <T>(event: string, subject: Subject<T>) => {
      on<T>(event, (data) => subject.next(withReadRoom(data as T & { room?: Room })));
    };

    on<WinClaimedEvent>('game:win-claimed', (data) => {
      const room = readRoom(data.room);
      this.winClaimed$.next({ room, claim: room.pendingWinClaim ?? data.claim });
    });

    on<{ claim: WinClaim; room: Room }>('game:win-confirmed', (data) => {
      const room = readRoom(data.room);
      const winners = room.claimedWins.filter((win) => win.type === data.claim.type);
      this.winConfirmed$.next({ room, winners, claim: winners[0] ?? data.claim });
    });

    on<{ rejected: WinClaim; room: Room }>('game:win-rejected', (data) => {
      const claimants = claimantsOf(data.rejected, tieMessages(data.room));
      this.winRejected$.next({
        room: readRoom(data.room),
        rejected: { ...data.rejected, claimants },
      });
    });

    on<PlayerJoinedEvent>('room:player-joined', (data) => {
      const message = decodeTie(data.player.name);
      const room = readRoom(data.room);

      if (!message) {
        this.playerJoined$.next({ ...data, room });
      } else if (message.kind === 'join' && room.pendingWinClaim) {
        // Per l'app è la stessa vincita chiamata, con un pretendente in più.
        this.winClaimed$.next({ room, claim: room.pendingWinClaim });
      }
    });

    on<PlayerConnectionChangedEvent>('room:player-connection-changed', (data) => {
      const room = readRoom(data.room);

      if (room.players.some((player) => player.id === data.playerId)) {
        this.playerConnectionChanged$.next({ ...data, room });
      }
    });

    forward('game:number-extracted', this.numberExtracted$);
    forward('game:started', this.gameStarted$);
    forward('game:finished', this.gameFinished$);
    forward('room:player-left', this.playerLeft$);
    forward('bank:disconnected', this.bankDisconnected$);
    forward('room:closed', this.roomClosed$);
  }

  private async joinClaim(
    roomId: string,
    playerId: string,
    type: WinType,
    cartella: Cartella,
  ): Promise<SocketResponse> {
    const room = (await this.getRoomState(roomId)).room;
    const claim = room?.pendingWinClaim;
    const player = room?.players.find((p) => p.id === playerId);

    if (!room || !player || claim?.type !== type) {
      return { success: false, message: PENDING_MESSAGE };
    }

    if (claim.claimants?.some((c) => c.playerId === playerId)) {
      return { success: true };
    }

    const sent = await this.sendTie(roomId, {
      kind: 'join',
      type,
      claimedAt: claim.claimedAt,
      claimant: {
        playerId,
        playerName: player.name,
        row: winningRow(cartella, room.extractedNumbers, type),
        claimedAt: Date.now(),
        cartella,
      },
    });

    return sent ? { success: true } : { success: false, message: PENDING_MESSAGE };
  }

  /**
   * Manda un messaggio di pari merito alla stanza (vedi utils/tie). Serve una
   * connessione a parte: entrare con quella principale ne cambierebbe il ruolo.
   */
  private sendTie(roomId: string, message: TieMessage): Promise<boolean> {
    const carrier = io(environment.wsUrl, {
      path: environment.socketPath,
      transports: ['polling', 'websocket'],
      tryAllTransports: true,
      forceNew: true,
      reconnection: false,
    });

    return new Promise((resolve) => {
      carrier.timeout(10000).emit(
        'player:join-room',
        { roomId, playerName: encodeTie(message) },
        (error: Error | null, response?: SocketResponse) => {
          carrier.disconnect();
          this.ngZone.run(() => resolve(!error && !!response?.success));
        },
      );
    });
  }

  private emitWithAck<T = SocketResponse>(event: string, payload?: unknown): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this.socket) {
        reject(new Error('Socket non connesso'));
        return;
      }

      const timeout = setTimeout(() => reject(new Error('Timeout socket')), 10000);

      const onResponse = (response: T) => {
        clearTimeout(timeout);
        this.ngZone.run(() => resolve(withReadRoom(response as T & { room?: Room })));
      };

      if (payload === undefined) {
        this.socket.emit(event, onResponse);
      } else {
        this.socket.emit(event, payload, onResponse);
      }
    });
  }
}
