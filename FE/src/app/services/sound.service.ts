import { DOCUMENT, Injectable, inject, signal } from '@angular/core';
import { WinType } from '../models/tombola.models';

const STORAGE_KEY = 'tombola_sound';

// Frequenze delle note (Hz).
const NOTE = {
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  G5: 783.99,
  C6: 1046.5,
} as const;

type NoteName = keyof typeof NOTE;

/** `at` e `length` sono in secondi. */
interface Tone {
  note: NoteName;
  at: number;
  length: number;
}

// Un battito dura un quarto di secondo.
const BEAT = 0.25;
const beats = (note: NoteName, at: number, length: number): Tone => ({
  note,
  at: at * BEAT,
  length: length * BEAT,
});

// Din-don: qualcuno ha dichiarato una vincita.
const CLAIM: Tone[] = [
  { note: 'G5', at: 0, length: 1.1 },
  { note: 'E5', at: 0.45, length: 1.5 },
];

// Arpeggio ascendente: vincita confermata.
const WIN: Tone[] = [
  { note: 'C5', at: 0, length: 0.5 },
  { note: 'E5', at: 0.12, length: 0.5 },
  { note: 'G5', at: 0.24, length: 0.5 },
  { note: 'C6', at: 0.36, length: 1.4 },
];

// Primo verso del ritornello di "Jingle Bells" (brano tradizionale): tombola!
const TOMBOLA: Tone[] = [
  beats('E5', 0, 1), beats('E5', 1, 1), beats('E5', 2, 2),
  beats('E5', 4, 1), beats('E5', 5, 1), beats('E5', 6, 2),
  beats('E5', 8, 1), beats('G5', 9, 1), beats('C5', 10, 1.5), beats('D5', 11.5, 0.5),
  beats('E5', 12, 4),
];

/**
 * Suoni delle vincite (dichiarazione, conferma, tombola) su Banco e giocatori, generati
 * con Web Audio (nessun file audio). Le estrazioni restano silenziose.
 * Il tono è quello di una campanella: un'onda sinusoidale con una componente
 * più acuta e un decadimento rapido.
 */
@Injectable({ providedIn: 'root' })
export class SoundService {
  readonly enabled = signal(localStorage.getItem(STORAGE_KEY) !== 'off');

  private context?: AudioContext;

  constructor() {
    // I browser, soprattutto sui telefoni, fanno partire l'audio solo dopo un tocco:
    // le vincite arrivano dal server, quindi lo si sblocca al primo gesto sulla pagina
    // (e di nuovo se il telefono lo sospende).
    const document = inject(DOCUMENT);

    for (const gesture of ['click', 'touchend', 'keydown']) {
      document.addEventListener(gesture, () => this.unlock(), { capture: true });
    }
  }

  toggle(): void {
    this.enabled.update((value) => !value);
    localStorage.setItem(STORAGE_KEY, this.enabled() ? 'on' : 'off');

    // Un assaggio, così chi riattiva i suoni sente subito che funzionano.
    if (this.enabled()) {
      this.play(CLAIM);
    }
  }

  claim(): void {
    this.play(CLAIM);
  }

  win(type: WinType): void {
    this.play(type === 'tombola' ? TOMBOLA : WIN);
  }

  private play(tones: Tone[]): void {
    if (!this.enabled()) {
      return;
    }

    const context = this.getContext();

    if (!context) {
      return;
    }

    if (context.state !== 'running') {
      void context.resume();
    }

    const start = context.currentTime + 0.02;

    for (const tone of tones) {
      this.bell(context, NOTE[tone.note], start + tone.at, tone.length);
    }
  }

  private unlock(): void {
    if (!this.enabled()) {
      return;
    }

    const context = this.getContext();

    if (context && context.state !== 'running') {
      void context.resume();
    }
  }

  private bell(context: AudioContext, frequency: number, at: number, length: number): void {
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0.0001, at);
    envelope.gain.exponentialRampToValueAtTime(0.18, at + 0.01);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + length);
    envelope.connect(context.destination);

    // Fondamentale e parziale inarmonico: danno il timbro "metallico" della campanella.
    for (const [ratio, level] of [[1, 1], [2.76, 0.3]] as const) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();

      oscillator.type = 'sine';
      oscillator.frequency.value = frequency * ratio;
      gain.gain.value = level;

      oscillator.connect(gain).connect(envelope);
      oscillator.start(at);
      oscillator.stop(at + length + 0.05);
    }
  }

  private getContext(): AudioContext | null {
    if (!this.context) {
      const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

      if (!Context) {
        return null;
      }

      this.context = new Context();
    }

    return this.context;
  }
}
