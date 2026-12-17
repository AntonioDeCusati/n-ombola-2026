import {
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { GameSessionService } from '../../services/game-session.service';
import { SocketService } from '../../services/socket.service';
import { catchError, finalize, from, map, of, startWith, switchMap } from 'rxjs';

@Component({
  selector: 'app-join-player',
  standalone: true,
  templateUrl: './join-player.html',
  styleUrl: './join-player.scss',
})
export class JoinPlayer implements OnInit {
  private readonly socket = inject(SocketService);
  private readonly session = inject(GameSessionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly errorMessage = signal<string | null>(null);

  protected readonly connected = toSignal(
    this.socket.onConnectionChanged(),
    {
      initialValue: this.socket.isConnected(),
    },
  );

  protected readonly roomCode = signal('');
  protected readonly playerName = signal('');
  protected readonly joining = signal(false);
  private readonly codeToCheck = computed(() => {
    const code = this.roomCode();
    return this.connected() && code.length === 4 ? code : null;
  });

  private readonly checkedRoom = toSignal(
    toObservable(this.codeToCheck).pipe(
      switchMap((code) => {
        if (!code) {
          return of(null);
        }

        return from(this.socket.getRoomState(code)).pipe(
          map((response) => ({
            code,
            error: response.success ? null : `Stanza ${code} non trovata o chiusa.`,
          })),
          catchError(() => of({ code, error: 'Impossibile verificare la stanza. Riprova.' })),
          startWith(null),
        );
      }),
    ),
    { initialValue: null },
  );

  protected readonly roomStatus = computed(() => {
    const status = this.checkedRoom();
    return status?.code === this.codeToCheck() ? status : null;
  });

  protected readonly roomDigits = computed(() => {
    const code = this.roomCode();
    return [
      code[0] ?? '',
      code[1] ?? '',
      code[2] ?? '',
      code[3] ?? '',
    ];
  });

  ngOnInit(): void {
    this.socket.connect();

    const inviteCode = this.route.snapshot.queryParamMap.get('stanza');
    if (inviteCode !== null) {
      if (/^[0-9]{4}$/.test(inviteCode)) {
        this.roomCode.set(inviteCode);
      } else {
        this.errorMessage.set('Link di invito non valido. Inserisci il codice stanza.');
      }
    }
  }

  protected clearCode(): void {
    this.roomCode.set('');
    this.errorMessage.set(null);
  }

  protected removeLastDigit(): void {
    this.roomCode.update(code => code.slice(0, -1));
    this.errorMessage.set(null);
  }

  protected join(): void {
    const code = this.roomCode();
    const name = this.playerName();
    if (!this.connected() || code.length !== 4 || !name.trim() || this.joining()) {
      return;
    }

    this.errorMessage.set(null);
    this.joining.set(true);

    from(this.socket.joinRoom(code, name)).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.joining.set(false)),
    ).subscribe({
      next: (response) => {
        if (!response.success) {
          this.errorMessage.set(
            response.message ??
            'Errore durante l\'accesso alla stanza.'
          );
          return;
        }

        this.session.setPlayerSession(
          response.room!,
          response.cartella!,
          response.playerId!,
          name,
        );

        this.router.navigate(['/giocatore']);
      },
      error: () => this.errorMessage.set('Impossibile accedere alla stanza. Riprova.'),
    });
  }

  protected goback(): void {
    this.router.navigate(['/']);
  }

  protected resetName(): void {
    this.playerName.set('');
  }

  protected appendDigit(value: string): void {
    if (this.roomCode().length >= 4) {
      return;
    }

    this.roomCode.update(code => code + value);
    this.errorMessage.set(null);
  }
}
