import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Snowfall } from './components/snowfall/snowfall';

@Component({
  selector: 'app-root',
  standalone: true,
  templateUrl: `./app.component.html`,
  styleUrl:'./app.component.scss',
  imports: [RouterOutlet, Snowfall],

})
export class AppComponent {}
