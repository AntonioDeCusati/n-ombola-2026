import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  input,
  output,
  viewChild,
} from '@angular/core';

/**
 * Modale natalizio riusabile.
 *
 * Contenuto: il testo va nel corpo, i pulsanti in un elemento con
 * l'attributo `dialog-actions`:
 *
 *   <app-xmas-dialog icon="🎄" title="Titolo" (dismissed)="...">
 *     <p>Testo</p>
 *     <div dialog-actions> <button>…</button> </div>
 *   </app-xmas-dialog>
 *
 * `dismissed` parte con il tasto Esc o il clic sullo sfondo.
 */
@Component({
  selector: 'app-xmas-dialog',
  standalone: true,
  templateUrl: './xmas-dialog.html',
  styleUrl: './xmas-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class XmasDialog implements AfterViewInit {
  readonly icon = input('🎄');
  readonly title = input.required<string>();
  readonly dismissed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLElement>>('dialog');

  ngAfterViewInit(): void {
    // Porta il focus nel modale, così la tastiera e gli screen reader partono da qui.
    this.dialog().nativeElement.focus();
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.dismissed.emit();
  }
}
