import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { DEMO_PATH } from './app.routes';
import { AuthService, initialsFor } from './core/auth/auth.service';

@Component({
  imports: [RouterLink, RouterOutlet],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly me = this.auth.me;
  protected readonly initials = computed(() => {
    const me = this.me();
    return me === null ? '' : initialsFor(me);
  });
  protected readonly signedOut = computed(() => this.auth.state().status === 'signedOut');

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  protected readonly inDemo = computed(() => {
    const path = this.url().split(/[?#]/)[0] ?? '';
    return path === `/${DEMO_PATH}` || path.startsWith(`/${DEMO_PATH}/`);
  });
  protected readonly onSignInPage = computed(() => this.url().startsWith('/sign-in'));

  constructor() {
    // Learn who is signed in for the header, even on pages without a guard.
    this.auth.ensureLoaded().catch(() => undefined);
  }

  protected async signOut(): Promise<void> {
    await this.auth.signOut().catch(() => undefined);
    await this.router.navigateByUrl('/sign-in');
  }
}
