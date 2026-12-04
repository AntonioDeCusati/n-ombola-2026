import { Component, DestroyRef, computed, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { EMPTY, catchError, from, switchMap } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SocketService } from '../../services/socket.service';
import { CelebrationService } from '../../services/celebration.service';
import { BankSessionService } from '../../services/bank-session.service';
import { SoundService } from '../../services/sound.service';
import { UpperCasePipe } from '@angular/common';
import { Room } from '../../models/tombola.models';
import { LightGarland } from '../../components/light-garland/light-garland';
import { NumberBauble } from '../../components/number-bauble/number-bauble';
import { RoomExitDialog } from '../../components/room-exit-dialog/room-exit-dialog';
import { MiniCartella } from '../../components/mini-cartella/mini-cartella';
import { ChristmasFinale } from '../../components/christmas-finale/christmas-finale';
import { FINALE_DELAY_MS, avatarOfPlayer, finaleWins } from '../../utils/xmas';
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
  protected readonly sound = inject(SoundService);
  private finaleTimer?: ReturnType<typeof setTimeout>;
  private autoTimer?: ReturnType<typeof setTimeout>;
  private countdownTimer?: ReturnType<typeof setInterval>;
  private cooldownTimer?: ReturnType<typeof setInterval>;

  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.destroyRef.onDestroy(() => {
      clearTimeout(this.finaleTimer);
      this.clearAutoTimers();
      clearInterval(this.cooldownTimer);
    });
  }

  protected readonly room = signal<Room | null>(null);
  protected readonly extractedNumbers = signal<number[]>([]);
  protected readonly lastNumber = signal<number | null>(null);
  protected readonly loading = signal(false);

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

  ngOnInit(): void {
    this.socket.connect();

    const roomId = this.bankSession.savedRoomId;

    if (!roomId) {
      this.router.navigate(['/crea-banco']);
      return;
    }

    this.rejoinOnConnect(roomId);

    this.socket.onNumberExtracted().subscribe((event) => {
      this.lastNumber.set(event.number);

      this.extractedNumbers.set(event.extractedNumbers);
    });
    this.socket.onWinClaimed().subscribe(({ room }) => {
      this.room.set(room);
      this.stopAutoExtraction();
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

    if (!roomId || this.pendingWinClaim() || this.loading() || this.cooldownMs() > 0) {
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
        if (response.number) {
          this.lastNumber.set(response.number);
        }
        if (response.extractedNumbers) {
          this.extractedNumbers.set(response.extractedNumbers);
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

  protected confirmWin(): void {
    const roomId = this.room()?.id;

    if (!roomId) {
      return;
    }

    from(this.socket.confirmWin(roomId)).subscribe((response) => {
      if (response.success && response.room) {
        this.room.set(response.room);
      }

      if (response.success && response.claim) {
        // Il Banco va sul proiettore: effetto sempre pieno.
        this.celebration.celebrate(response.claim.type, true);
        this.sound.win(response.claim.type);

        if (response.claim.type === 'tombola') {
          this.finaleTimer = setTimeout(() => this.finaleOpen.set(true), FINALE_DELAY_MS);
        }
      }
    });
  }

  protected rejectWin(): void {
    const roomId = this.room()?.id;

    if (!roomId) {
      return;
    }

    from(this.socket.rejectWin(roomId)).subscribe((response) => {
      if (response.success && response.room) {
        this.room.set(response.room);
      }
    });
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
   * solo dopo la risposta del server, così conto alla rovescia ed estrazioni
   * restano sempre allineati e un errore non si accumula.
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
