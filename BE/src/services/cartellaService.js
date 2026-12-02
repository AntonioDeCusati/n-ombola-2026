/**
 * Generazione delle cartelle della tombola.
 *
 * Non esiste un numero massimo di cartelle: ogni giocatore che entra ne riceve
 * una generata al momento, valida secondo le regole ufficiali:
 * - 3 righe × 9 colonne
 * - 5 numeri per riga (15 totali)
 * - colonna i: numeri da (i === 0 ? 1 : i*10) a (i === 0 ? 9 : i*10+9)
 * - ogni colonna ha 1-3 numeri, ordinati dall'alto in basso
 */

const ROWS = 3;
const COLUMNS = 9;
const NUMBERS_PER_ROW = 5;
const NUMBERS_PER_CARTELLA = ROWS * NUMBERS_PER_ROW;

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pickSorted(count, min, max) {
  const pool = [];
  for (let n = min; n <= max; n++) pool.push(n);
  return shuffle(pool).slice(0, count).sort((a, b) => a - b);
}

/** Ogni colonna ha 1-3 numeri, per un totale di 15. */
function distributeColumnCounts() {
  const counts = Array(COLUMNS).fill(1);
  let remaining = NUMBERS_PER_CARTELLA - COLUMNS;
  while (remaining > 0) {
    const col = Math.floor(Math.random() * COLUMNS);
    if (counts[col] < ROWS) {
      counts[col]++;
      remaining--;
    }
  }
  return counts;
}

/** Sceglie in quali righe sta ogni colonna, in modo che ogni riga abbia 5 numeri. */
function assignRows(colCounts) {
  const rowCounts = Array(ROWS).fill(0);
  const assignments = [];

  for (let col = 0; col < COLUMNS; col++) {
    const available = [0, 1, 2].filter((r) => rowCounts[r] < NUMBERS_PER_ROW);
    const rows = shuffle(available).slice(0, colCounts[col]);
    rows.forEach((r) => rowCounts[r]++);
    assignments.push(rows.sort((a, b) => a - b));
  }

  if (rowCounts.some((c) => c !== NUMBERS_PER_ROW)) return null;
  return assignments;
}

/** Genera una cartella valida con l'id indicato. */
export function generateCartella(id) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const colCounts = distributeColumnCounts();
    const rowAssignments = assignRows(colCounts);
    if (!rowAssignments) continue;

    const grid = Array.from({ length: ROWS }, () => Array(COLUMNS).fill(null));

    for (let col = 0; col < COLUMNS; col++) {
      const min = col === 0 ? 1 : col * 10;
      const max = col === 0 ? 9 : col * 10 + 9;
      const nums = pickSorted(colCounts[col], min, max);
      rowAssignments[col].forEach((row, i) => {
        grid[row][col] = nums[i];
      });
    }

    const numbers = grid.flat().filter((n) => n !== null);
    if (numbers.length === NUMBERS_PER_CARTELLA && new Set(numbers).size === NUMBERS_PER_CARTELLA) {
      return { id, grid, numbers: numbers.sort((a, b) => a - b) };
    }
  }

  throw new Error(`Impossibile generare la cartella ${id}`);
}

/** Identifica una cartella dai suoi numeri, per evitare doppioni nella stessa stanza. */
export function cartellaKey(cartella) {
  return cartella.numbers.join(',');
}
