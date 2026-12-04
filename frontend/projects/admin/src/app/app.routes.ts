import { Routes } from '@angular/router';
import { TournamentsPage } from './tournaments/tournaments-page';
import { ImportPage } from './import/import-page';
import { EntriesPage } from './entries/entries-page';
import { DrawsPage } from './draws/draws-page';
import { DeskPage } from './desk/desk-page';
import { EditDrawPage } from './edit/edit-draw-page';
import { PublishPage } from './publish/publish-page';
import { MatchCardsPage } from './print/match-cards-page';
import { DrawSheetsPrintPage } from './print/draw-sheets-print-page';
import { CheckInPage } from './print/checkin-page';
import { EventsPage } from './events/events-page';
import { AnnouncePage } from './announce/announce-page';

export const routes: Routes = [
  { path: '', component: TournamentsPage, title: 'Tournaments · Tournament desk' },
  { path: 'print/draw/:tid/:eventId', component: DrawSheetsPrintPage, title: 'Draw sheets' },
  { path: 'print/:tid', component: MatchCardsPage, title: 'Match cards' },
  { path: 'checkin/:tid', component: CheckInPage, title: 'Check-in list' },
  {
    // The header menu (app.html) links to these pages for the open tournament.
    path: 'tournaments/:id',
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'import' },
      { path: 'events', component: EventsPage, title: 'Events · Tournament desk' },
      { path: 'import', component: ImportPage, title: 'Import & fix · Tournament desk' },
      { path: 'entries', component: EntriesPage, title: 'Entries · Tournament desk' },
      { path: 'draws', component: DrawsPage, title: 'Seeding & byes · Tournament desk' },
      { path: 'draws/:eventId', component: DrawsPage, title: 'Seeding & byes · Tournament desk' },
      { path: 'edit', component: EditDrawPage, title: 'Edit draw · Tournament desk' },
      { path: 'desk', component: DeskPage, title: 'Scoring desk · Tournament desk' },
      { path: 'announcements', component: AnnouncePage, title: 'Announcements · Tournament desk' },
      { path: 'publish', component: PublishPage, title: 'Publish · Tournament desk' },
    ],
  },
  { path: '**', redirectTo: '' },
];
