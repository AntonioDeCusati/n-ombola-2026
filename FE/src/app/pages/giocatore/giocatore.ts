import { Component, DestroyRef, ElementRef, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { DRAW_FX_MS, DrawFxService } from '../../services/draw-fx.service';
import { BehaviorSubject, EMPTY, catchError, filter, from, map, merge, switchMap, take, tap, timer } from 'rxjs';
import { GameSessionService } from '../../services/game-session.service';
import { SocketService } from '../../services/socket.service';
import { CelebrationService } from '../../services/celebration.service';
import { SoundService } from '../../services/sound.service';
import { NumberBauble } from '../../components/number-bauble/number-bauble';
import { LightGarland } from '../../components/light-garland/light-garland';
import { WaitingRoom } from '../../components/waiting-room/waiting-room';
import { XmasDialog } from '../../components/xmas-dialog/xmas-dialog';
import { Room, WinClaim, WinType } from '../../models/tombola.models';
import {
  FINALE_DELAY_MS,
  WIN_BANNER_MS,
  WIN_TYPES,
  avatarOfPlayer,
  finaleWins,
  playerAvatar,
} from '../../utils/xmas';
import { ChristmasFinale } from '../../components/christmas-finale/christmas-finale';
import { WinTypePipe } from '../../utils/win-type.pipe';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { UpperCasePipe } from '@angular/common';

interface Notice {
  icon: string;
  title: string;
  message: string;
}

const NOTICES = {
  roomLost: {
    icon: '❄️',
    title: 'Stanza non trovata',
    message:
      'La stanza non esiste più: il Banco potrebbe averla chiusa oppure il server è stato riavviato. Chiedi il nuovo codice al Banco per rientrare.',
  },
  roomClosed: {
    icon: '🎁',
    title: 'Il Banco ha chiuso la stanza',
    message: 'La partita è finita qui. Se il Banco ne apre una nuova, chiedi il codice per entrare.',
  },
  gameFinished: {
    icon: '🏆',
    title: 'Partita terminata',
    message: 'La tombola è stata assegnata. Grazie per aver giocato!',
  },
} satisfies Record<string, Notice>;

//TODO: Implementare metodi per disabilitiare i pulsanti di quaterna cinquina e tombola in base alle condizioni di vincita
//TODO: implementare la logica per rimanere sempre in ascolto dei numeri che vengono lanciati
//TODO: imlementare la logica per la visualizzazione della verifca della vincita e la conferma o meno da parte del banco
@Component({
  selector: 'app-giocatore',
  standalone: true,
  templateUrl: './giocatore.html',
  styleUrl: './giocatore.scss',
  imports: [
    UpperCasePipe,
    NumberBauble,
    LightGarland,
    WinTypePipe,
    XmasDialog,
    ChristmasFinale,
    WaitingRoom,
  ],
})
export class Giocatore implements OnInit {
  private readonly session = inject(GameSessionService);
  private readonly socket = inject(SocketService);
  private readonly router = inject(Router);
  private readonly celebration = inject(CelebrationService);
  private readonly drawFx = inject(DrawFxService);
  private readonly resultTitle = viewChild<ElementRef<HTMLElement>>('resultTitle');
  protected readonly sound = inject(SoundService);

  private readonly destroyRef = inject(DestroyRef);

  /**
   * Quanto aspetta il Banco prima di far uscire un numero, oltre all'animazione;
   * `null` finché c'è una vincita in verifica e il numero resta nell'urna.
   */
  private readonly drawWait = new BehaviorSubject<number | null>(0);

  constructor() {
    // Come sul Banco, il banner di vincita si chiude da solo. Quello della tombola
    // resta di più: dietro ci sono coriandoli e slitta, poi arrivano gli auguri.
    effect((onCleanup) => {
      const result = this.winResult();

      if (!result?.success) {
        return;
      }

      const timer = setTimeout(
        () => this.winResult.set(null),
        result.winType === 'tombola' ? FINALE_DELAY_MS : WIN_BANNER_MS,
      );
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected readonly room = this.session.room;
  protected readonly playerId = this.session.playerId;
  protected readonly cartella = this.session.cartella;
  protected readonly extractedNumbers = this.session.extractedNumbers;

  protected playerName = signal('');
  protected readonly myName = this.session.playerName;
  protected roomCode = signal('');
  protected readonly pendingWin = signal<WinType | null>(null);
  protected readonly winResult = signal<{
    success: boolean;
    winType: WinType;
    winners: { playerId: string; playerName: string }[];
  } | null>(null);

  protected readonly winTypes = WIN_TYPES;

  /** Vincita in verifica chiamata da altri, a cui non ci si è aggiunti. */
  private readonly rivalClaim = signal<WinClaim | null>(null);

  /**
   * La vincita di un altro che c'è anche sulla propria cartella. Ci si può
   * aggiungere; se dividere o sfidarsi lo si decide a voce.
   */
  protected readonly sharedWin = computed(() => {
    const claim = this.rivalClaim();
    return claim && this.hasWin(claim.type) ? claim : null;
  });

  /** Perché l'ultima richiesta di vincita non è andata a buon fine. */
  protected readonly claimError = signal<string | null>(null);

  /** Avviso a pieno schermo quando la stanza non è più disponibile. */
  protected readonly notice = signal<Notice | null>(null);

  /**
   * Schermata di chiusura: compare a tombola assegnata, ma solo dopo che
   * si è chiuso il banner della vincita.
   */
  protected readonly showFinale = computed(
    () => this.room()?.status === 'finished' && !this.winResult(),
  );

  protected readonly finaleEntries = computed(() => finaleWins(this.room()));

  protected readonly myAvatar = computed(() => playerAvatar(this.cartella()?.id));

  protected readonly connected = toSignal(this.socket.onConnectionChanged(), {
    initialValue: this.socket.isConnected(),
  });

  protected readonly hasJoined = computed(() => !!this.cartella());

  /** Il Banco non ha ancora avviato la partita. */
  protected readonly inWaitingRoom = computed(
    () => this.hasJoined() && this.room()?.status === 'waiting',
  );

  protected readonly markedCount = computed(() => {
    const cartella = this.cartella();

    if (!cartella) {
      return 0;
    }

    return cartella.numbers.filter((number) =>
      this.session.isNumberExtracted(number),
    ).length;
  });

  protected readonly lastExtractedNumber = computed(
    () => this.extractedNumbers().at(-1) ?? null,
  );

  ngOnInit(): void {
    this.socket.connect();

    this.rejoinOnConnect();
    this.listenWaitingRoom();
    this.listenNumberExtracted();
    this.listenWinClaimed();
    this.listenWinConfirmed();
    this.listenWinRejected();
    this.listenGameFinished();
    this.listenRoomClosed();
  }

  protected join(): void {
    from(this.socket.joinRoom(this.roomCode(), this.playerName()))
      .pipe(
        filter((response) => response.success),
        tap((response) => {
          this.session.setPlayerSession(
            response.room!,
            response.cartella!,
            response.playerId!,
            this.playerName(),
          );
        }),
      )
      .subscribe();
  }

  protected avatarOf(playerId: string): string {
    return avatarOfPlayer(this.room(), playerId);
  }

  protected canClaimWinType(winType: WinType): boolean {
    return this.session.canClaimWinType(winType);
  }

  protected claimWin(winType: WinType): void {
    const roomId = this.session.roomId();
    const playerId = this.session.playerId();

    if (!roomId || !playerId) {
      return;
    }

    // Da scollegati la richiesta resterebbe in coda e partirebbe più tardi, a sorpresa.
    if (!this.socket.isConnected()) {
      this.claimError.set('Sei disconnesso: riprova quando torna la connessione.');
      return;
    }

    this.pendingWin.set(winType);

    // Se la richiesta viene accettata, l'attesa resta aperta fino alla decisione
    // del Banco; altrimenti si chiude subito e si spiega perché.
    from(this.socket.claimWin(roomId, playerId, winType, this.cartella()!)).subscribe({
      next: (response) => {
        if (!response.success) {
          this.failClaim(response.message ?? 'La richiesta non è stata accettata.');
        }
      },
      error: () => this.failClaim('Il server non risponde. Controlla la connessione e riprova.'),
    });
  }

  protected joinSharedWin(type: WinType): void {
    // Da scollegati l'avviso resta, per riprovare.
    if (this.socket.isConnected()) {
      this.rivalClaim.set(null);
    }

    this.claimWin(type);
  }

  protected dismissSharedWin(): void {
    this.rivalClaim.set(null);
  }

  /** Se si è tra chi ha chiamato la vincita in verifica. */
  private isClaimant(claim: WinClaim | null | undefined): boolean {
    const playerId = this.session.playerId();
    return !!claim?.claimants?.some((claimant) => claimant.playerId === playerId);
  }

  private failClaim(message: string): void {
    // L'attesa può essersi già risolta, ad esempio al rientro dopo una disconnessione.
    const claimOnServer = this.isClaimant(this.room()?.pendingWinClaim);

    if (!this.pendingWin() || claimOnServer) {
      return;
    }

    this.pendingWin.set(null);
    this.claimError.set(message);
  }

  /**
   * A ogni (ri)connessione si rientra nella stanza con la stessa cartella e si
   * recupera ciò che è successo nel frattempo (numeri estratti, esito dei reclami).
   */
  private rejoinOnConnect(): void {
    this.socket
      .onConnected()
      .pipe(
        switchMap(() => {
          const stored = this.session.getStoredSession();

          if (!stored?.roomId) {
            return EMPTY;
          }

          const playerName = stored.playerName ?? '';
          const waitingFor = this.pendingWin();

          return from(
            this.socket.joinRoom(stored.roomId, playerName, stored.playerId ?? undefined),
          ).pipe(
            map((response) => ({ response, playerName, waitingFor })),
            // Nessuna risposta: la sessione resta, si riprova alla prossima connessione.
            catchError(() => EMPTY),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ response, playerName, waitingFor }) => {
        if (response.success) {
          this.session.setPlayerSession(
            response.room!,
            response.cartella!,
            response.playerId!,
            playerName,
          );
          this.syncPendingClaim(response.room!, response.playerId!, waitingFor);
          return;
        }

        // La stanza salvata non c'è più (backend riavviato, stanza chiusa)
        // o la partita è finita: la vecchia cartella non serve a nulla.
        if (response.error === 'ROOM_NOT_FOUND' || response.error === 'GAME_FINISHED') {
          this.pendingWin.set(null);
          this.notice.set(
            response.error === 'GAME_FINISHED' ? NOTICES.gameFinished : NOTICES.roomLost,
          );
        }
      });
  }

  /** Allinea l'attesa del reclamo alla stanza: il Banco può aver deciso mentre si era scollegati. */
  private syncPendingClaim(room: Room, playerId: string, waitingFor: WinType | null): void {
    const pending = room.pendingWinClaim;

    this.drawWait.next(pending ? null : 0);

    const called = this.isClaimant(pending);
    this.rivalClaim.set(called ? null : pending);

    if (pending && called) {
      this.pendingWin.set(pending.type);
      return;
    }

    if (!waitingFor || this.pendingWin() !== waitingFor) {
      return;
    }

    const winners = room.claimedWins.filter((claim) => claim.type === waitingFor);

    if (!winners.some((winner) => winner.playerId === playerId)) {
      this.failClaim('Mentre eri disconnesso la richiesta non è stata confermata.');
      return;
    }

    this.pendingWin.set(null);
    this.winResult.set({ success: true, winType: waitingFor, winners });
  }

  protected isMarked(value: number | null): boolean {
    return value !== null && this.session.isNumberExtracted(value);
  }

  protected hasAmbo(): boolean {
    const card = this.cartella();

    if (!card) {
      return false;
    }

    return card.grid.some(
      (row) =>
        row.filter((n) => n !== null && this.session.isNumberExtracted(n))
          .length >= 2,
    );
  }

  protected hasTerna(): boolean {
    const card = this.cartella();

    if (!card) {
      return false;
    }

    return card.grid.some(
      (row) =>
        row.filter((n) => n !== null && this.session.isNumberExtracted(n))
          .length >= 3,
    );
  }

  protected hasQuaterna(): boolean {
    const card = this.cartella();

    if (!card) {
      return false;
    }

    return card.grid.some(
      (row) =>
        row.filter((n) => n !== null && this.session.isNumberExtracted(n))
          .length >= 4,
    );
  }

  protected hasCinquina(): boolean {
    const card = this.cartella();

    if (!card) {
      return false;
    }

    return card.grid.some(
      (row) =>
        row.filter((n) => n !== null && this.session.isNumberExtracted(n))
          .length >= 5,
    );
  }

  protected hasTombola(): boolean {
    const card = this.cartella();

    if (!card) {
      return false;
    }

    return card.numbers.every((number) =>
      this.session.isNumberExtracted(number),
    );
  }

  protected goBack(): void {
    this.router.navigate(['/']);
  }

  protected isWinAlreadyClaimed(winType: WinType): boolean {
    const room = this.room();

    if (!room) {
      return false;
    }

    return room.claimedWins.some((claim) => claim.type === winType);
  }

  protected canClaim(winType: WinType): boolean {
    return !this.isWinAlreadyClaimed(winType) && this.hasWin(winType);
  }

  private hasWin(winType: WinType): boolean {
    switch (winType) {
      case 'ambo':
        return this.hasAmbo();

      case 'terna':
        return this.hasTerna();

      case 'quaterna':
        return this.hasQuaterna();

      case 'cinquina':
        return this.hasCinquina();

      case 'tombola':
        return this.hasTombola();

      default:
        return false;
    }
  }

  /** Chi entra ed esce in attesa del via, e l'avvio della partita. */
  private listenWaitingRoom(): void {
    merge(
      this.socket.onPlayerJoined(),
      this.socket.onPlayerLeft(),
      this.socket.onPlayerConnectionChanged(),
    )
      .pipe(
        // A partita avviata la stanza del server anticiperebbe il numero,
        // che qui deve comparire quando la pallina atterra sul Banco.
        filter(({ room }) => room.status === 'waiting' && this.inWaitingRoom()),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ room }) => this.session.updateRoom(room));

    this.socket
      .onGameStarted()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(async ({ room }) => {
        // Lo stesso "3, 2, 1… Si parte!" del proiettore, poi la cartella.
        await this.drawFx.countdown();

        // Un rientro in stanza può aver già aggiornato tutto nel frattempo.
        if (this.inWaitingRoom()) {
          this.session.updateRoom({ ...room, extractedNumbers: this.extractedNumbers() });
        }
      });
  }

  private listenNumberExtracted(): void {
    this.socket
      .onNumberExtracted()
      .pipe(
        tap(() => this.drawWait.value !== null && this.drawWait.next(0)),
        // Il numero compare sul telefono quando la pallina atterra sul Banco.
        // Se intanto qualcuno chiama una vincita, si riparte dopo la decisione.
        switchMap((event) =>
          this.drawWait.pipe(
            switchMap((wait) => (wait === null ? EMPTY : timer(wait + DRAW_FX_MS))),
            take(1),
            map(() => event),
          ),
        ),
        tap((event) => {
          this.session.updateExtractedNumbers(event.extractedNumbers);
        }),
      )
      .subscribe();
  }

  /** Qualcuno ha chiamato una vincita: stesso din-don del Banco. */
  private listenWinClaimed(): void {
    this.socket
      .onWinClaimed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ claim }) => {
        this.sound.claim();
        this.drawWait.next(null);

        if (this.isClaimant(claim)) {
          this.rivalClaim.set(null);
        } else if (claim.claimants?.length === 1) {
          // Solo alla prima chiamata: le aggiunte non riaprono un avviso già chiuso.
          this.rivalClaim.set(claim);
        }
      });
  }

  private listenWinConfirmed(): void {
    this.socket
      .onWinConfirmed()
      .pipe(
        tap(({ room, claim, winners }) => {
          this.pendingWin.set(null);
          this.rivalClaim.set(null);

          // La stanza del server ha già il numero trattenuto: qui esce a suo tempo.
          this.session.updateRoom({ ...room, extractedNumbers: this.extractedNumbers() });
          this.drawWait.next(WIN_BANNER_MS);

          this.celebration.celebrate(
            claim.type,
            winners.some((winner) => winner.playerId === this.session.playerId()),
          );
          this.sound.win(claim.type);

          this.winResult.set({ success: true, winType: claim.type, winners });

          // Titolo della vincita che esplode lettera per lettera, dopo il rendering della modale.
          setTimeout(() => void this.drawFx.explodeTitle(this.resultTitle()?.nativeElement ?? null));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  private listenWinRejected(): void {
    this.socket.onWinRejected()
      .pipe(
        tap(({ room, rejected  }) => {
          this.pendingWin.set(null);
          this.rivalClaim.set(null);

          this.session.updateRoom({ ...room, extractedNumbers: this.extractedNumbers() });
          this.drawWait.next(0);

          this.winResult.set({
            success: false,
            winType: rejected.type,
            winners: rejected.claimants ?? [rejected],
          });
        }),
      )
      .subscribe();
  }

  /** Il Banco ha chiuso la stanza: la sessione salvata non serve più. */
  private listenRoomClosed(): void {
    this.socket
      .onRoomClosed()
      // A partita conclusa il Banco può chiudere la stanza: la schermata di
      // chiusura resta com'è, non serve un avviso sopra gli auguri.
      .pipe(
        tap(() => {
          if (!this.showFinale()) {
            this.notice.set(NOTICES.roomClosed);
          }
        }),
      )
      .subscribe();
  }

  /** Dalla schermata di chiusura si torna alla Home e la sessione si butta. */
  protected leaveFinale(): void {
    this.session.clearSession();
    this.router.navigate(['/']);
  }

  /** L'avviso è un vicolo cieco: la sessione si butta e si torna alla Home. */
  protected dismissNotice(): void {
    this.notice.set(null);
    this.session.clearSession();
    this.router.navigate(['/']);
  }

  private listenGameFinished(): void {
    this.socket
      .onGameFinished()
      .pipe(
        take(1),
        tap(({ room }) => this.session.updateRoom(room)),
      )
      .subscribe();
  }
}
