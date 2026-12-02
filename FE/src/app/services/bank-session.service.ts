import { Injectable, inject } from '@angular/core';
import { SocketService } from './socket.service';

const ROOM_STORAGE_KEY = 'roomId';

/** Stanza del Banco salvata nel browser, per riprenderla dopo un refresh o un'uscita. */
@Injectable({ providedIn: 'root' })
export class BankSessionService {
  private readonly socket = inject(SocketService);

  get savedRoomId(): string | null {
    return sessionStorage.getItem(ROOM_STORAGE_KEY);
  }

  save(roomId: string): void {
    sessionStorage.setItem(ROOM_STORAGE_KEY, roomId);
  }

  clear(): void {
    sessionStorage.removeItem(ROOM_STORAGE_KEY);
  }

  /**
   * Chiude la stanza sul server e dimentica quella salvata.
   * Anche se il server non risponde la stanza salvata viene dimenticata:
   * il Banco ha scelto di chiuderla e non deve rientrarci per sbaglio.
   */
  async closeRoom(roomId: string): Promise<void> {
    try {
      await this.socket.closeRoom(roomId);
    } catch {
      // Nessuna risposta (timeout / socket non connesso): si procede comunque.
    } finally {
      this.clear();
    }
  }
}
