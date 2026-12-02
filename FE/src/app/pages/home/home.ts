import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { XmasScene } from '../../components/xmas-scene/xmas-scene';

@Component({
  selector: 'app-home',
  standalone: true,
  templateUrl: './home.html',
  styleUrl: './home.scss',
  imports: [XmasScene],
})
export class Home {
  
  private readonly router: Router = inject(Router);

  enterAsPlayer(): void {
    this.router.navigate(['/unisciti-giocatore']);
  }

  enterAsHost(): void {
    this.router.navigate(['/crea-banco']);
  }

}
