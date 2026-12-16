import { Location } from '@angular/common';
import { Component, DestroyRef, computed, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { QRCodeComponent } from 'angularx-qrcode';
import { SocketService } from '../../services/socket.service';
import { BankSessionService } from '../../services/bank-session.service';
import { from } from 'rxjs';
import { Room, Player } from '../../models/tombola.models';
import { LightGarland } from '../../components/light-garland/light-garland';
import { RoomExitDialog } from '../../components/room-exit-dialog/room-exit-dialog';
import { PlayerTree } from '../../components/player-tree/player-tree';
import { DrawFxService } from '../../services/draw-fx.service';
import { playerAvatar } from '../../utils/xmas';

@Component({
  selector: 'app-lobby-desk',
  templateUrl: './lobby-desk.html',
  styleUrl: './lobby-desk.scss',
  standalone: true,
  imports: [LightGarland, QRCodeComponent, RoomExitDialog, PlayerTree],
})
export class LobbyDesk implements OnInit {
  private readonly socket = inject(SocketService);
  private readonly bankSession = inject(BankSessionService);
  private readonly router = inject(Router);
  private readonly drawFx = inject(DrawFxService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly location = inject(Location);

  /** Countdown d'avvio in corso: il pulsante non si può premere due volte. */
  protected readonly starting = signal(false);

  protected readonly connected = toSignal(this.socket.onConnectionChanged(), {
    initialValue: this.socket.isConnected(),
  });

  protected readonly room = signal<Room | null>(null);
  protected readonly inviteUrl = computed(() => {
    const roomId = this.room()?.id;
    if (!roomId) {
      return null;
    }

    const route = this.router.createUrlTree(['/unisciti-giocatore'], {
      queryParams: { stanza: roomId },
    });
    const path = this.location.prepareExternalUrl(this.router.serializeUrl(route));
    return new URL(path, window.location.origin).href;
  });
  protected readonly players = signal<Player[]>([]);
  protected readonly loading = signal(false);
  protected readonly search = signal('');
  protected readonly exitDialogOpen = signal(false);

  protected readonly filteredPlayers = computed(() => {
    const term = this.search().toLowerCase();

    if (!term) {
      return this.players();
    }

    return this.players().filter((player) =>
      player.name.toLowerCase().includes(term),
    );
  });

  protected readonly playerCount = computed(() => this.players().length);

  protected readonly offlineCount = computed(
    () => this.players().filter((player) => !player.connected).length,
  );

  ngOnInit(): void {
    this.socket.connect();

    // A ogni (ri)connessione si rientra nella stanza e si aggiorna l'elenco giocatori.
    this.socket
      .onConnected()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.resumeOrCreateRoom());

    this.socket.onPlayerJoined().subscribe((event) => {
      this.room.set(event.room);

      this.players.set(event.room.players);
    });

    this.socket.onPlayerLeft().subscribe((event) => {
      this.room.set(event.room);

      this.players.set(event.room.players);
    });

    // Un giocatore perde la connessione o si riconnette: aggiorna il badge.
    this.socket.onPlayerConnectionChanged().subscribe((event) => {
      this.room.set(event.room);

      this.players.set(event.room.players);
    });
  }

  /**
   * Dopo un refresh (o un rientro) il Banco riprende la sua stanza, con i
   * giocatori già entrati. Una stanza nuova si crea solo se non ce n'è una
   * salvata o se non esiste più (es. backend riavviato) o è già finita.
   */
  private resumeOrCreateRoom(): void {
    const savedRoomId = this.bankSession.savedRoomId;

    if (!savedRoomId) {
      this.createRoom();
      return;
    }

    from(this.socket.rejoinBankRoom(savedRoomId)).subscribe({
      next: async (response) => {
        const room = response.room;

        if (!response.success || !room) {
          this.createRoom();
          return;
        }

        if (room.status === 'finished') {
          // Partita conclusa: la stanza vecchia si chiude e se ne apre una nuova.
          await this.bankSession.closeRoom(savedRoomId);
          this.createRoom();
          return;
        }

        if (room.status !== 'waiting') {
          // Partita in corso: si torna direttamente al tabellone.
          this.router.navigate(['/banco']);
          return;
        }

        this.room.set(room);
        this.players.set(room.players);
      },
      // Nessuna risposta: non si crea un'altra stanza, si riprova alla prossima connessione.
      error: () => undefined,
    });
  }

  protected createRoom(): void {
    from(this.socket.createRoom()).subscribe((response) => {
      if (!response.success || !response.room) {
        return;
      }

      this.room.set(response.room);
      this.bankSession.save(response.room.id);

      this.players.set(response.room.players);
    });
  }

  protected startGame(): void {
    const roomId = this.room()?.id;

    if (!roomId || this.starting()) {
      return;
    }

    this.starting.set(true);

    from(
      this.socket.startGame(roomId),
    ).subscribe({
      next: async (response) => {
        if (!response.success) {
          this.starting.set(false);
          return;
        }

        // "3, 2, 1… Si parte!" sul proiettore, poi il tabellone.
        await this.drawFx.countdown();
        this.router.navigate(['/banco']);
      },
      error: () => this.starting.set(false),
    });
  }

  /** "Esci" e "Chiudi Stanza" chiedono sempre cosa fare della stanza. */
  protected askExit(): void {
    if (!this.room()) {
      // Nessuna stanza ancora creata: niente da decidere.
      this.router.navigate(['/']);
      return;
    }

    this.exitDialogOpen.set(true);
  }

  protected stay(): void {
    this.exitDialogOpen.set(false);
  }

  /** Si esce, ma la stanza resta attiva: "Console Banco" la riprende. */
  protected keepSession(): void {
    this.exitDialogOpen.set(false);
    this.router.navigate(['/']);
  }

  /** Chiude la stanza attuale e ne apre subito una nuova, con un altro codice. */
  protected async newSession(): Promise<void> {
    const roomId = this.room()?.id;

    this.exitDialogOpen.set(false);

    if (roomId) {
      await this.bankSession.closeRoom(roomId);
    }

    this.room.set(null);
    this.players.set([]);
    this.search.set('');

    this.createRoom();
  }

  /** Chiusura definitiva: la stanza sparisce dal server e non verrà più ripresa. */
  protected async closeRoom(): Promise<void> {
    const roomId = this.room()?.id;

    this.exitDialogOpen.set(false);

    if (roomId) {
      await this.bankSession.closeRoom(roomId);
    }

    this.socket.disconnect();
    this.router.navigate(['/']);
  }

  protected avatarOf(cartellaId: number): string {
    return playerAvatar(cartellaId);
  }
}
