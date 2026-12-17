import { Cartella, Room, WinClaim, WinClaimant, WinType } from '../models/tombola.models';

/**
 * Pari merito senza modifiche al server.
 *
 * Il server registra un solo vincitore per premio e non inoltra messaggi tra i
 * client. L'unico testo libero che distribuisce a tutta la stanza è il nome di
 * chi entra: i messaggi viaggiano così, come nomi di "giocatori fantasma", che
 * qui vengono letti e tolti dalla stanza prima che il resto dell'app la veda.
 */
const PREFIX = '~tie~';

type Winner = Pick<WinClaimant, 'playerId' | 'playerName' | 'row'>;

export type TieMessage =
  /** Un giocatore si aggiunge alla vincita in verifica. */
  | { kind: 'join'; type: WinType; claimedAt: number; claimant: WinClaimant }
  /** Il Banco comunica chi ha vinto davvero. */
  | { kind: 'winners'; type: WinType; claimedAt: number; winners: Winner[] };

export function encodeTie(message: TieMessage): string {
  return PREFIX + JSON.stringify(message);
}

export function decodeTie(name: string): TieMessage | null {
  if (!name.startsWith(PREFIX)) {
    return null;
  }

  try {
    return JSON.parse(name.slice(PREFIX.length)) as TieMessage;
  } catch {
    return null;
  }
}

export function tieMessages(room: Room): TieMessage[] {
  return room.players
    .map((player) => decodeTie(player.name))
    .filter((message): message is TieMessage => message !== null);
}

/** Chi ha chiamato una vincita: il primo lo conosce il server, gli altri i messaggi. */
export function claimantsOf(claim: WinClaim, messages: TieMessage[]): WinClaimant[] {
  const { playerId, playerName, row, claimedAt, cartella } = claim;
  const claimants: WinClaimant[] = [{ playerId, playerName, row, claimedAt, cartella }];

  for (const message of messages) {
    if (
      message.kind === 'join' &&
      message.type === claim.type &&
      message.claimedAt === claim.claimedAt &&
      !claimants.some((c) => c.playerId === message.claimant.playerId)
    ) {
      claimants.push(message.claimant);
    }
  }

  return claimants;
}

/** La stanza come la vede l'app: senza fantasmi e con tutti i vincitori. */
export function readRoom(room: Room): Room {
  const messages = tieMessages(room);
  const players = room.players.filter((player) => !player.name.startsWith(PREFIX));
  const pending = room.pendingWinClaim;

  return {
    ...room,
    players,
    playerCount: players.length,
    pendingWinClaim: pending && { ...pending, claimants: claimantsOf(pending, messages) },
    claimedWins: room.claimedWins.flatMap((win) => {
      // Vale l'ultimo messaggio: una conferma può essere stata ritentata.
      const decision = messages
        .filter((m) => m.type === win.type && m.claimedAt === win.claimedAt)
        .filter((m) => m.kind === 'winners')
        .at(-1);

      return decision ? decision.winners.map((winner) => ({ ...win, ...winner })) : [win];
    }),
  };
}

/** La riga della cartella che completa la vincita; la tombola non ne ha una. */
export function winningRow(cartella: Cartella, extracted: number[], type: WinType): number | null {
  if (type === 'tombola') {
    return null;
  }

  const needed = { ambo: 2, terna: 3, quaterna: 4, cinquina: 5 }[type];
  const row = cartella.grid.findIndex(
    (numbers) => numbers.filter((n) => n !== null && extracted.includes(n)).length >= needed,
  );

  return row === -1 ? null : row;
}
