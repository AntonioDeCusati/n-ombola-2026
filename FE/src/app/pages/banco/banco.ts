import { Component, DestroyRef, computed, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { filter, finalize, from, tap } from 'rxjs';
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

const AUTO_EXTRACTION_SECONDS = 10;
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

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.finaleTimer));
  }

  protected readonly room = signal<Room | null>(null);
  protected readonly extractedNumbers = signal<number[]>([]);
  protected readonly lastNumber = signal<number | null>(null);
  protected readonly loading = signal(false);
  protected readonly autoExtraction = signal(false);
  protected readonly autoExtractionSeconds = AUTO_EXTRACTION_SECONDS;
  protected readonly countdown = signal(AUTO_EXTRACTION_SECONDS);

  private extractionInterval?: ReturnType<typeof setInterval>;
  private countdownInterval?: ReturnType<typeof setInterval>;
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

    // Rientra nel canale della stanza: senza questo, dopo un refresh il Banco
    // non riceverebbe più gli eventi (ad esempio le vincite dichiarate).
    from(this.socket.rejoinBankRoom(roomId)).subscribe({
      next: (response) => {
        if (!response.success || !response.room) {
          // Stanza non più esistente (es. backend riavviato): se ne crea una nuova.
          this.bankSession.clear();
          this.router.navigate(['/crea-banco']);
          return;
        }

        this.room.set(response.room);

        // Rientro in una partita già conclusa: si va dritti agli auguri.
        if (response.room.status === 'finished') {
          this.finaleOpen.set(true);
        }

        this.extractedNumbers.set(response.room.extractedNumbers);

        const extracted = response.room.extractedNumbers;

        if (extracted.length > 0) {
          this.lastNumber.set(extracted.at(-1) ?? null);
        }
      },
    });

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

  protected avatarOf(playerId: string): string {
    return avatarOfPlayer(this.room(), playerId);
  }

  protected isLastExtracted(number: number): boolean {
    return this.lastNumber() === number;
  }

  protected isExtracted(number: number): boolean {
    return this.extractedNumbers().includes(number);
  }

  protected extractNumber(): void {
    const roomId = this.room()?.id;
    if (!roomId) {
      return;
    }

    if (this.pendingWinClaim()) {
      return;
    }

    this.loading.set(true);

    from(this.socket.extractNumber(roomId))
      .pipe(
        filter((response) => !!response && response.success),
        tap((response) => {
          if (response.number) {
            this.lastNumber.set(response.number);
          }
          if (response.extractedNumbers) {
            this.extractedNumbers.set(response.extractedNumbers);
          }
        }),
        finalize(() => {
          this.loading.set(false);
        }),
      )
      .subscribe();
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

  private startAutoExtraction(): void {
    this.autoExtraction.set(true);
    this.countdown.set(AUTO_EXTRACTION_SECONDS);

    this.countdownInterval = setInterval(() => {
      if (this.countdown() > 1) {
        this.countdown.update((value) => value - 1);
      } else {
        this.countdown.set(AUTO_EXTRACTION_SECONDS);
      }
    }, 1000);

    this.extractionInterval = setInterval(() => {
      this.extractNumber();
    }, AUTO_EXTRACTION_SECONDS * 1000);
  }

  private stopAutoExtraction(): void {
    this.autoExtraction.set(false);

    if (this.extractionInterval) {
      clearInterval(this.extractionInterval);
    }

    if (this.countdownInterval) {
      clearInterval(this.countdownInterval);
    }
  }
}
