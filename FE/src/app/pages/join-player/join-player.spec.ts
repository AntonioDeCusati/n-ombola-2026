import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { BehaviorSubject } from 'rxjs';
import { GameSessionService } from '../../services/game-session.service';
import { SocketService } from '../../services/socket.service';
import { JoinPlayer } from './join-player';

describe('JoinPlayer', () => {
  let connection: BehaviorSubject<boolean>;
  let socket: jasmine.SpyObj<SocketService>;

  beforeEach(() => {
    connection = new BehaviorSubject(false);
    socket = jasmine.createSpyObj<SocketService>('SocketService', [
      'connect', 'isConnected', 'onConnectionChanged', 'getRoomState', 'joinRoom',
    ]);
    socket.isConnected.and.callFake(() => connection.value);
    socket.onConnectionChanged.and.returnValue(connection);
    socket.getRoomState.and.resolveTo({ success: true });

    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'unisciti-giocatore', component: JoinPlayer }]),
        { provide: SocketService, useValue: socket },
        { provide: GameSessionService, useValue: {} },
      ],
    });
  });

  it('precompila il codice e verifica la stanza appena il socket si connette', async () => {
    const harness = await RouterTestingHarness.create('/unisciti-giocatore?stanza=0123');
    const digits = harness.routeNativeElement?.querySelectorAll('.digit-box') ?? [];

    expect(Array.from(digits, (digit) => digit.textContent?.trim())).toEqual(['0', '1', '2', '3']);
    expect(socket.getRoomState).not.toHaveBeenCalled();

    connection.next(true);
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(socket.getRoomState).toHaveBeenCalledOnceWith('0123');
    expect(harness.routeNativeElement?.querySelector('.room-found')?.textContent).toContain('0123');
    expect(socket.joinRoom).not.toHaveBeenCalled();
  });

  it('segnala un invito non valido e permette di inserire il codice a mano', async () => {
    connection.next(true);
    const harness = await RouterTestingHarness.create('/unisciti-giocatore?stanza=abc');
    const page = harness.routeNativeElement!;

    expect(page.querySelector('[role="alert"]')?.textContent).toContain('Link di invito non valido');
    expect(socket.getRoomState).not.toHaveBeenCalled();

    Array.from(page.querySelectorAll<HTMLButtonElement>('.key-btn')).slice(0, 4)
      .forEach((button) => button.click());
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(socket.getRoomState).toHaveBeenCalledOnceWith('1234');
  });

  it('segnala una stanza chiusa aperta dal link di invito', async () => {
    connection.next(true);
    socket.getRoomState.and.resolveTo({ success: false });

    const harness = await RouterTestingHarness.create('/unisciti-giocatore?stanza=1234');
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(harness.routeNativeElement?.querySelector('.room-not-found')?.textContent)
      .toContain('Stanza 1234 non trovata o chiusa');
  });
});
