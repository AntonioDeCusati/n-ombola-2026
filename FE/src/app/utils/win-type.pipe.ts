import { Pipe, PipeTransform } from '@angular/core';
import { WinType } from '../models/tombola.models';
import { WIN_TYPE_META } from './xmas';

/**
 * Mostra una vincita con la sua emoji:
 *   {{ type | winType }}          → "⭐ Terna"
 *   {{ type | winType:'emoji' }}  → "⭐"
 *   {{ type | winType:'label' }}  → "Terna"
 */
@Pipe({ name: 'winType', standalone: true })
export class WinTypePipe implements PipeTransform {
  transform(
    type: WinType | null | undefined,
    part: 'full' | 'emoji' | 'label' = 'full',
  ): string {
    if (!type) {
      return '';
    }

    const { emoji, label } = WIN_TYPE_META[type];

    switch (part) {
      case 'emoji':
        return emoji;
      case 'label':
        return label;
      default:
        return `${emoji} ${label}`;
    }
  }
}
