import { Routes } from '@angular/router';
import { LivePage } from './live/live-page';
import { PublicDrawsPage } from './draws/draws-page';
import { PublicEntriesPage } from './entries/entries-page';
import { PlayerPage } from './player/player-page';
import { ScreenPage } from './screen/screen-page';

export const routes: Routes = [
  { path: '', component: LivePage, title: 'Live · Badminton Tournament' },
  { path: 'draws', component: PublicDrawsPage, title: 'Draws · Badminton Tournament' },
  { path: 'draws/:code', component: PublicDrawsPage, title: 'Draws · Badminton Tournament' },
  { path: 'entries', component: PublicEntriesPage, title: 'Entries · Badminton Tournament' },
  { path: 'player', component: PlayerPage, title: 'Find a player · Badminton Tournament' },
  // Full-screen court display for a TV at the venue.
  { path: 'screen', component: ScreenPage, title: 'Courts · Badminton Tournament' },
  { path: '**', redirectTo: '' },
];
