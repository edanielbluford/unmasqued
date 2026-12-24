import { Routes } from '@angular/router';
import { redirectSignedIn, requireSignIn } from './core/auth/auth.guards';
import { CompleteSignInPage } from './features/auth/pages/complete-sign-in.page';
import { SignInPage } from './features/auth/pages/sign-in.page';
import { CharacterDirectoryPage } from './features/characters/pages/character-directory.page';
import { CharacterDetailPage } from './features/characters/pages/character-detail.page';
import { HomePage } from './features/games/pages/home.page';

/** The sample chronicle and in-browser import, which need no account. */
export const DEMO_PATH = 'demo';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    component: HomePage,
    canActivate: [requireSignIn],
    title: 'Your games | Unmasqued',
  },
  {
    path: 'sign-in',
    component: SignInPage,
    canActivate: [redirectSignedIn],
    title: 'Sign in | Unmasqued',
  },
  {
    path: 'sign-in/complete',
    component: CompleteSignInPage,
    title: 'Finish signing in | Unmasqued',
  },
  {
    path: `${DEMO_PATH}/characters`,
    component: CharacterDirectoryPage,
    title: 'Your characters | Unmasqued demo',
  },
  {
    path: `${DEMO_PATH}/characters/:characterId`,
    component: CharacterDetailPage,
    title: 'Character sheet | Unmasqued demo',
  },
  { path: DEMO_PATH, pathMatch: 'full', redirectTo: `${DEMO_PATH}/characters` },
  { path: '**', redirectTo: '' },
];
