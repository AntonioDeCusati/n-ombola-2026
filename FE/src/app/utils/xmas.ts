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
