import { Component, DestroyRef, ElementRef, computed, inject, OnInit, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { EMPTY, catchError, from, switchMap } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SocketService } from '../../services/socket.service';
import { CelebrationService } from '../../services/celebration.service';
import { BankSessionService } from '../../services/bank-session.service';
import { SoundService } from '../../services/sound.service';
import { DrawFxService } from '../../services/draw-fx.service';
import { UpperCasePipe } from '@angular/common';
import { Room, WinType } from '../../models/tombola.models';
import { LightGarland } from '../../components/light-garland/light-garland';
import { NumberBauble } from '../../components/number-bauble/number-bauble';
import { RoomExitDialog } from '../../components/room-exit-dialog/room-exit-dialog';
import { MiniCartella } from '../../components/mini-cartella/mini-cartella';
import { ChristmasFinale } from '../../components/christmas-finale/christmas-finale';
import { FINALE_DELAY_MS, WIN_BANNER_MS, avatarOfPlayer, finaleWins } from '../../utils/xmas';
import { WinTypePipe } from '../../utils/win-type.pipe';

// Velocità dell'estrazione automatica. Il minimo (5s) lascia il tempo di vedere
// la pallina e la casella sul tabellone prima del numero successivo.
const AUTO_SPEED_OPTIONS = [5, 8, 10, 15] as const;
const DEFAULT_AUTO_SECONDS = 10;
const AUTO_SPEED_KEY = 'tombola_auto_seconds';

// Se la stanza non comunica la pausa tra estrazioni (non dovrebbe succedere).
const FALLBACK_PAUSE_MS = 2000;

function loadAutoSeconds(): number {
  const saved = Number(localStorage.getItem(AUTO_SPEED_KEY));
  return (AUTO_SPEED_OPTIONS as readonly number[]).includes(saved) ? saved : DEFAULT_AUTO_SECONDS;
}

/** Esito di una richiesta di estrazione. */
type ExtractionResult = 'ok' | 'wait' | 'finished' | 'error';

@Component({
  selector: 'app-banco',
  standalone: true,
  templateUrl: './banco.html',
  styleUrl: './banco.scss',
  imports: [
    UpperCasePipe,
    LightGarland,
    NumberBauble,
    WinTypePipe,
    RoomExitDialog,
    MiniCartella,
    ChristmasFinale,
  ],
})
export class Banco implements OnInit {
  private readonly socket = inject(SocketService);
  private readonly router = inject(Router);
  private readonly bankSession = inject(BankSessionService);
  private readonly celebration = inject(CelebrationService);
  private readonly drawFx = inject(DrawFxService);
  protected readonly sound = inject(SoundService);
  private readonly bauble = viewChild(NumberBauble, { read: ElementRef });
  private readonly winTitle = viewChild<ElementRef<HTMLElement>>('winTitle');
  private finaleTimer?: ReturnType<typeof setTimeout>;
  private winBannerTimer?: ReturnType<typeof setTimeout>;
  /** Numero che sta uscendo dall'urna, e l'eventuale successivo arrivato nel frattempo. */
  private animating: number | null = null;
  /** L'animazione in corso: si risolve quando la pallina è atterrata. */
  private animation: Promise<unknown> = Promise.resolve();
  private resumeTimer?: ReturnType<typeof setTimeout>;
  /** Numero rimasto nell'urna perché nel frattempo è stata chiamata una vincita. */
  protected readonly held = signal<{ number: number; list: number[] } | null>(null);
  private queued: { number: number; list: number[] } | null = null;
  private autoTimer?: ReturnType<typeof setTimeout>;
  private countdownTimer?: ReturnType<typeof setInterval>;
  private cooldownTimer?: ReturnType<typeof setInterval>;

  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.destroyRef.onDestroy(() => {
      clearTimeout(this.finaleTimer);
      clearTimeout(this.winBannerTimer);
      clearTimeout(this.resumeTimer);
      // Spegne anche il ciclo: se sta aspettando la pallina non deve ripartire.
      this.stopAutoExtraction();
      clearInterval(this.cooldownTimer);
    });
  }

  protected readonly room = signal<Room | null>(null);
  protected readonly extractedNumbers = signal<number[]>([]);
  protected readonly lastNumber = signal<number | null>(null);
  protected readonly loading = signal(false);
  /** Urna e volo della pallina in corso: pallina e tabellone si aggiornano all'atterraggio. */
  protected readonly drawing = signal(false);
  protected readonly landed = signal(false);
  /** Banner a tutto schermo della vincita appena confermata. */
  protected readonly winBanner = signal<{
    type: WinType;
    winners: { id: string; name: string; avatar: string }[];
  } | null>(null);

  // Estrazione automatica
  protected readonly autoExtraction = signal(false);
  protected readonly autoSpeedOptions = AUTO_SPEED_OPTIONS;
  protected readonly autoSeconds = signal(loadAutoSeconds());
  protected readonly countdown = signal(this.autoSeconds());
  // Cambia a ogni ciclo: serve a far ripartire il bastoncino di zucchero.
  protected readonly cycle = signal(0);

  // Pausa minima tra due estrazioni (la decide il server)
  protected readonly cooldownMs = signal(0);
  protected readonly cooldownSeconds = computed(() => Math.ceil(this.cooldownMs() / 1000));

  protected readonly boardNumbers = Array.from({ length: 90 }, (_, i) => i + 1);
  protected readonly exitDialogOpen = signal(false);
  protected readonly finaleOpen = signal(false);

  protected readonly finaleEntries = computed(() => finaleWins(this.room()));

  protected readonly extractedCount = computed(
    () => this.extractedNumbers().length,
  );

  protected readonly latestExtractions = computed(() =>
    [...this.extractedNumbers()].reverse().slice(0, 10),
  );

  protected readonly pendingWinClaim = computed(
    () => this.room()?.pendingWinClaim ?? null,
  );

  /** Chi ha chiamato la vincita in attesa: più di uno in caso di pari merito. */
  protected readonly claimants = computed(() => this.pendingWinClaim()?.claimants ?? []);

  /** Chi il Banco esclude dal premio, ad esempio perché ha perso la sfida. */
  private readonly excludedIds = signal<string[]>([]);

  protected readonly winnerIds = computed(() =>
    this.claimants()
      .map((claimant) => claimant.playerId)
      .filter((id) => !this.excludedIds().includes(id)),
  );

  ngOnInit(): void {
    this.socket.connect();

    const roomId = this.bankSession.savedRoomId;

    if (!roomId) {
      this.router.navigate(['/crea-banco']);
      return;
    }

    this.rejoinOnConnect(roomId);

    this.socket.onNumberExtracted().subscribe((event) => {
      void this.showExtraction(event.number, event.extractedNumbers);
    });
    this.socket.onWinClaimed().subscribe(({ room }) => {
      this.room.set(room);
      this.stopAutoExtraction();
      clearTimeout(this.resumeTimer);
      this.drawFx.cancelDraw();
      this.sound.claim();
    });
  }

  /**
   * Rientra nel canale della stanza a ogni (ri)connessione: senza questo, dopo un
   * refresh o un calo di rete il Banco non riceverebbe più gli eventi (ad esempio
   * le vincite dichiarate).
   */
  private rejoinOnConnect(roomId: string): void {
    this.socket
      .onConnected()
      .pipe(
        switchMap(() =>
          // Nessuna risposta: si riprova alla prossima connessione.
          from(this.socket.rejoinBankRoom(roomId)).pipe(catchError(() => EMPTY)),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((response) => {
        if (!response.success || !response.room) {
          // Stanza non più esistente (es. backend riavviato): se ne crea una nuova.
          this.bankSession.clear();
          this.router.navigate(['/crea-banco']);
          return;
        }

        this.syncRoom(response.room);
      });
  }

  /** Allinea il tabellone allo stato della stanza sul server. */
  private syncRoom(room: Room): void {
    this.room.set(room);
    this.extractedNumbers.set(room.extractedNumbers);
    this.lastNumber.set(room.extractedNumbers.at(-1) ?? null);

    // Una vincita chiamata mentre si era scollegati ferma l'estrazione automatica.
    if (room.pendingWinClaim) {
      this.stopAutoExtraction();
    }

    // Rientro in una partita già conclusa: si va dritti agli auguri.
    if (room.status === 'finished') {
      this.finaleOpen.set(true);
    }
  }

  protected avatarOf(playerId: string): string {
    return avatarOfPlayer(this.room(), playerId);
  }

  protected isLastExtracted(number: number): boolean {
    return this.lastNumber() === number;
  }

  protected isExtracted(number: number): boolean {
    return this.extractedNumbers().includes(number);
  }

  /** Estrazione manuale: il pulsante è già disabilitato durante la pausa. */
  protected extractNumber(): void {
    void this.requestExtraction();
  }

  /**
   * Chiede un numero al server. Il ritmo lo decide il server (`debounceMs`):
   * dopo ogni estrazione parte il conto alla rovescia, e se il server risponde
   * comunque DEBOUNCE si usa il suo `waitMs`.
   */
  private async requestExtraction(): Promise<ExtractionResult> {
    const roomId = this.room()?.id;

    if (!roomId || this.pendingWinClaim() || this.held() || this.loading() || this.drawing() || this.cooldownMs() > 0) {
      return 'wait';
    }

    // Da scollegati le richieste si accoderebbero: si aspetta la riconnessione.
    if (!this.socket.isConnected()) {
      return 'wait';
    }

    this.loading.set(true);

    try {
      const response = await this.socket.extractNumber(roomId);

      if (response?.success) {
        if (response.number && response.extractedNumbers) {
          void this.showExtraction(response.number, response.extractedNumbers);
        }
        this.startCooldown(this.room()?.debounceMs ?? FALLBACK_PAUSE_MS);
        return 'ok';
      }

      if (response?.error === 'DEBOUNCE') {
        this.startCooldown(response.waitMs ?? this.room()?.debounceMs ?? FALLBACK_PAUSE_MS);
        return 'wait';
      }

      return response?.error === 'ALL_EXTRACTED' ? 'finished' : 'error';
    } catch {
      return 'error';
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * Mostra un numero appena estratto: urna, volo della pallina, poi pallina e
   * tabellone si aggiornano. Risposta del server ed evento socket portano lo
   * stesso numero: il secondo si ignora.
   */
  private async showExtraction(number: number, list: number[]): Promise<void> {
    if (number === this.animating || number === this.held()?.number || this.extractedNumbers().includes(number)) {
      return;
    }

    if (this.pendingWinClaim()) {
      this.held.set({ number, list });
      return;
    }

    if (this.animating !== null) {
      this.queued = { number, list };
      return;
    }

    this.animating = number;
    this.drawing.set(true);

    const target = this.bauble()?.nativeElement.querySelector('.bauble') ?? null;
    const animation = this.drawFx
      .drawFromUrn(number, this.extractedNumbers(), target)
      .catch(() => false);
    this.animation = animation;
    const shown = await animation;

    // Vincita chiamata mentre la pallina usciva: l'estrazione si ferma qui.
    if (this.pendingWinClaim()) {
      this.held.set({ number, list });
      this.animating = null;
      this.drawing.set(false);
      return;
    }

    this.landed.set(shown);
    this.lastNumber.set(number);
    this.extractedNumbers.set(list);
    this.animating = null;
    this.drawing.set(false);

    const next = this.queued;
    this.queued = null;

    if (next) {
      void this.showExtraction(next.number, next.list);
    }
  }

  /** Conto alla rovescia della pausa tra estrazioni. */
  private startCooldown(ms: number): void {
    clearInterval(this.cooldownTimer);

    const end = Date.now() + ms;
    this.cooldownMs.set(ms);

    this.cooldownTimer = setInterval(() => {
      const left = end - Date.now();

      if (left <= 0) {
        clearInterval(this.cooldownTimer);
        this.cooldownMs.set(0);
      } else {
        this.cooldownMs.set(left);
      }
    }, 200);
  }

  /** "Esci" chiede cosa fare della stanza. */
  protected askExit(): void {
    this.exitDialogOpen.set(true);
  }

  protected stay(): void {
    this.exitDialogOpen.set(false);
  }

  /** Si esce, ma la stanza resta attiva: "Console Banco" la riprende. */
  protected keepSession(): void {
    this.exitDialogOpen.set(false);
    this.stopAutoExtraction();
    this.router.navigate(['/']);
  }

  /** Chiude la stanza attuale e riparte dalla lobby con una stanza nuova. */
  protected async newSession(): Promise<void> {
    await this.endSession();
    this.router.navigate(['/crea-banco']);
  }

  /** Chiusura definitiva: la stanza sparisce dal server e non verrà più ripresa. */
  protected async closeRoom(): Promise<void> {
    await this.endSession();
    this.socket.disconnect();
    this.router.navigate(['/']);
  }

  private async endSession(): Promise<void> {
    const roomId = this.room()?.id;

    this.exitDialogOpen.set(false);
    this.stopAutoExtraction();

    if (roomId) {
      await this.bankSession.closeRoom(roomId);
    }
  }

  protected toggleAutoExtraction(): void {
    if (this.autoExtraction()) {
      this.stopAutoExtraction();
    } else {
      this.startAutoExtraction();
    }
  }

  protected toggleWinner(playerId: string): void {
    this.excludedIds.update((ids) =>
      ids.includes(playerId) ? ids.filter((id) => id !== playerId) : [...ids, playerId],
    );
  }

  protected confirmWin(): void {
    const roomId = this.room()?.id;

    if (!roomId || this.winnerIds().length === 0) {
      return;
    }

    from(this.socket.confirmWin(roomId, this.winnerIds())).subscribe((response) => {
      if (response.success && response.room) {
        this.room.set(response.room);
      }

      if (response.success && response.claim && response.winners) {
        this.excludedIds.set([]);

        // A tombola assegnata non c'è più niente da estrarre.
        if (response.claim.type === 'tombola') {
          this.held.set(null);
        } else {
          this.resumeDraw(WIN_BANNER_MS);
        }

        // Il Banco va sul proiettore: effetto sempre pieno.
        this.celebration.celebrate(response.claim.type, true);
        this.sound.win(response.claim.type);
        this.showWinBanner(
          response.claim.type,
          response.winners.map((win) => ({ id: win.playerId, name: win.playerName })),
        );

        if (response.claim.type === 'tombola') {
          this.finaleTimer = setTimeout(() => this.finaleOpen.set(true), FINALE_DELAY_MS);
        }
      }
    });
  }

  /** Vincitore a tutto schermo, con il titolo che esplode lettera per lettera. */
  private showWinBanner(type: WinType, winners: { id: string; name: string }[]): void {
    clearTimeout(this.winBannerTimer);
    this.winBanner.set({
      type,
      winners: winners.map((winner) => ({ ...winner, avatar: this.avatarOf(winner.id) })),
    });

    // Dopo che Angular ha disegnato il banner.
    setTimeout(() => void this.drawFx.explodeTitle(this.winTitle()?.nativeElement ?? null));
    this.winBannerTimer = setTimeout(() => this.winBanner.set(null), WIN_BANNER_MS);
  }

  protected rejectWin(): void {
    const roomId = this.room()?.id;

    if (!roomId) {
      return;
    }

    from(this.socket.rejectWin(roomId)).subscribe((response) => {
      if (response.success && response.room) {
        this.excludedIds.set([]);
        this.room.set(response.room);
        this.resumeDraw(0);
      }
    });
  }

  /** Deciso sulla vincita, il numero rimasto nell'urna esce. */
  private resumeDraw(delayMs: number): void {
    const held = this.held();

    if (!held) {
      return;
    }

    this.resumeTimer = setTimeout(() => {
      this.held.set(null);
      void this.showExtraction(held.number, held.list);
    }, delayMs);
  }

  /** Cambia la velocità dell'estrazione automatica (salvata nel browser). */
  protected setAutoSpeed(seconds: number): void {
    if (!(AUTO_SPEED_OPTIONS as readonly number[]).includes(seconds)) {
      return;
    }

    this.autoSeconds.set(seconds);
    localStorage.setItem(AUTO_SPEED_KEY, String(seconds));

    // Se è già in corso, il nuovo ritmo vale da subito.
    if (this.autoExtraction()) {
      this.runAutoCycle();
    }
  }

  private startAutoExtraction(): void {
    this.autoExtraction.set(true);
    this.runAutoCycle();
  }

  /**
   * Un ciclo = attesa, estrazione, poi il ciclo successivo. Il successivo parte
   * solo quando la pallina è atterrata: i telefoni mostrano il numero in quel
   * momento, e l'attesa è il tempo che hanno per chiamare una vincita.
   */
  private runAutoCycle(): void {
    this.clearAutoTimers();

    const seconds = this.autoSeconds();
    this.countdown.set(seconds);
    this.cycle.update((value) => value + 1);

    // Solo grafica: non scende sotto 1 finché l'estrazione non è avvenuta.
    this.countdownTimer = setInterval(() => {
      this.countdown.update((value) => Math.max(1, value - 1));
    }, 1000);

    this.autoTimer = setTimeout(async () => {
      const result = await this.requestExtraction();
      await this.animation;

      // Nel frattempo una vincita chiamata, o il Banco, può aver fermato tutto.
      if (!this.autoExtraction()) {
        return;
      }

      if (result === 'finished') {
        this.stopAutoExtraction();
        return;
      }

      this.runAutoCycle();
    }, seconds * 1000);
  }

  private stopAutoExtraction(): void {
    this.autoExtraction.set(false);
    this.clearAutoTimers();
  }

  private clearAutoTimers(): void {
    clearTimeout(this.autoTimer);
    clearInterval(this.countdownTimer);
  }
}
