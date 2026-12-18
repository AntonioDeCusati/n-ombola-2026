import { Room, WinType } from '../models/tombola.models';

/**
 * Emoji ed etichetta di ogni vincita: una sola definizione,
 * così pulsanti, modali e Banco mostrano sempre lo stesso simbolo.
 */
export const WIN_TYPE_META: Record<WinType, { label: string; emoji: string }> = {
  ambo: { label: 'Ambo', emoji: '🔔' },
  terna: { label: 'Terna', emoji: '⭐' },
  quaterna: { label: 'Quaterna', emoji: '🎁' },
  cinquina: { label: 'Cinquina', emoji: '🦌' },
  tombola: { label: 'Tombola', emoji: '🎅' },
};

/** In ordine di gioco. */
export const WIN_TYPES: readonly WinType[] = ['ambo', 'terna', 'quaterna', 'cinquina', 'tombola'];

/**
 * Avatar dei giocatori. Nessuno coincide con le emoji delle vincite
 * (🔔 ⭐ 🎁 🦌 🎅), per non creare confusione.
 */
const PLAYER_AVATARS = [
  '🤶', '⛄', '🧝', '🍪', '🥛', '🎄', '🧦', '🐧',
  '🍭', '🕯️', '🛷', '🍫', '🧣', '🧤', '🍊', '🎶',
] as const;

const FALLBACK_AVATAR = '🎄';

/** L'avatar dipende dalla cartella, quindi per ogni giocatore resta sempre lo stesso. */
export function playerAvatar(cartellaId: number | null | undefined): string {
  if (!cartellaId || cartellaId < 1) {
    return FALLBACK_AVATAR;
  }

  return PLAYER_AVATARS[(cartellaId - 1) % PLAYER_AVATARS.length];
}

/** Avatar di un giocatore della stanza, dato il suo id. */
export function avatarOfPlayer(room: Room | null, playerId: string | null | undefined): string {
  const player = room?.players.find((p) => p.id === playerId);

  return playerAvatar(player?.cartellaId);
}

/** Quanto resta il banner di una vincita confermata, sul Banco e sui telefoni. */
export const WIN_BANNER_MS = 4500;

/**
 * Dopo la conferma della tombola: il tempo di coriandoli (circa 4s), slitta (4,5s)
 * e jingle (4s) prima degli auguri finali. Vale per Banco e Giocatori.
 */
export const FINALE_DELAY_MS = 6500;

/** Una riga dell'albo d'oro nella schermata di chiusura. */
export interface FinaleWin {
  type: WinType;
  playerName: string;
  avatar: string;
}

/** Le vincite confermate della stanza, in ordine di gioco, per l'albo d'oro. */
export function finaleWins(room: Room | null): FinaleWin[] {
  if (!room) {
    return [];
  }

  return room.claimedWins.map((win) => ({
    type: win.type,
    playerName: win.playerName,
    avatar: avatarOfPlayer(room, win.playerId),
  }));
}
