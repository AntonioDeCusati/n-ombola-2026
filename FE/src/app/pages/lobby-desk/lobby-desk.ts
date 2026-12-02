import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { SocketService } from '../../services/socket.service';
import { from } from 'rxjs';
import { Room, Player } from '../../models/tombola.models';
import { LightGarland } from '../../components/light-garland/light-garland';
import { playerAvatar } from '../../utils/xmas';

@Component({
  selector: 'app-lobby-desk',
  templateUrl: './lobby-desk.html',
  styleUrl: './lobby-desk.scss',
  standalone: true,
  imports: [LightGarland],
})
export class LobbyDesk implements OnInit {
  private readonly socket = inject(SocketService);
  private readonly router = inject(Router);

  protected readonly connected = toSignal(this.socket.onConnectionChanged(), {
    initialValue: this.socket.isConnected(),
  });

  protected readonly room = signal<Room | null>(null);
  protected readonly players = signal<Player[]>([]);
  protected readonly loading = signal(false);
  protected readonly search = signal('');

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

    this.resumeOrCreateRoom();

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

  protected goback(): void {
    this.router.navigate(['/']);
  }

  /**
   * Dopo un refresh (o un rientro) il Banco riprende la sua stanza, con i
   * giocatori già entrati. Una stanza nuova si crea solo se non ce n'è una
   * salvata o se non esiste più (es. backend riavviato) o è già finita.
   */
  private resumeOrCreateRoom(): void {
    const savedRoomId = sessionStorage.getItem('roomId');

    if (!savedRoomId) {
      this.createRoom();
      return;
    }

    from(this.socket.rejoinBankRoom(savedRoomId)).subscribe({
      next: (response) => {
        const room = response.room;

        if (!response.success || !room) {
          this.createRoom();
          return;
        }

        if (room.status === 'finished') {
          // Partita conclusa: la stanza vecchia si chiude e se ne apre una nuova.
          from(this.socket.closeRoom(savedRoomId)).subscribe({
            complete: () => this.createRoom(),
            error: () => this.createRoom(),
          });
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
      error: () => this.createRoom(),
    });
  }

  protected createRoom(): void {
    from(this.socket.createRoom()).subscribe((response) => {
      if (!response.success || !response.room) {
        return;
      }

      this.room.set(response.room);
      sessionStorage.setItem(
        'roomId',
        response.room.id,
      );

      this.players.set(response.room.players);
    });
  }

  protected startGame(): void {
    const roomId = this.room()?.id;

    if (!roomId) {
      return;
    }

    from(
      this.socket.startGame(roomId),
    ).subscribe((response) => {
      if (!response.success) {
        return;
      }
      this.router.navigate(['/banco']);
    });
  }

  /** Chiusura definitiva: la stanza sparisce dal server e non verrà più ripresa. */
  protected closeRoom(): void {
    const roomId = this.room()?.id;

    const done = () => {
      sessionStorage.removeItem('roomId');
      this.socket.disconnect();
      this.router.navigate(['/']);
    };

    if (!roomId) {
      done();
      return;
    }

    from(this.socket.closeRoom(roomId)).subscribe({
      complete: done,
      error: done,
    });
  }

  protected leave(): void {
    this.router.navigate(['/']);
  }

  protected avatarOf(cartellaId: number): string {
    return playerAvatar(cartellaId);
  }
}
