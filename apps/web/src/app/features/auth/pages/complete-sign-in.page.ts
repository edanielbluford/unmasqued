import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, type OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { apiErrorCode, AuthService } from '../../../core/auth/auth.service';
import { takeReturnUrl } from '../../../core/auth/return-url';

type CompleteState = 'ready' | 'signingIn' | 'invalid' | 'failed';

/**
 * Where the emailed link lands: /sign-in/complete#token=…
 *
 * Signing in waits for a click. Some mail providers open every link in an
 * email to scan it, and an automatic sign-in would spend the one-time link
 * before the person got to it.
 */
@Component({
  imports: [RouterLink],
  template: `
    <section class="auth-page">
      <div class="auth-card">
        @switch (state()) {
          @case ('invalid') {
            <p class="eyebrow">Sign-in link</p>
            <h1>This link can't be used</h1>
            <p class="lede" role="alert">
              It has expired, has already been used, or was copied incompletely. Each link works
              once, for 15 minutes.
            </p>
            <a class="button" routerLink="/sign-in">Send a new link</a>
          }
          @default {
            <p class="eyebrow">Almost there</p>
            <h1>Finish signing in</h1>
            <p class="lede">Continue to sign in to Unmasqued on this device.</p>
            @if (state() === 'failed') {
              <p class="error" role="alert">{{ failure() }}</p>
            }
            <button type="button" [disabled]="state() === 'signingIn'" (click)="continue()">
              {{ state() === 'signingIn' ? 'Signing in…' : 'Continue to Unmasqued' }}
            </button>
          }
        }
      </div>
    </section>
  `,
  styleUrl: './auth-page.scss',
})
export class CompleteSignInPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private token: string | undefined;

  protected readonly state = signal<CompleteState>('ready');
  protected readonly failure = signal('');

  ngOnInit(): void {
    const fragment = this.route.snapshot.fragment ?? '';
    const token = new URLSearchParams(fragment).get('token');
    if (token === null || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      this.state.set('invalid');
      return;
    }
    this.token = token;
    // Take the token out of the address bar and history.
    void this.router.navigate([], { relativeTo: this.route, replaceUrl: true, fragment: undefined });
  }

  protected async continue(): Promise<void> {
    if (this.token === undefined) return;
    this.state.set('signingIn');
    try {
      await this.auth.completeSignIn(this.token);
      await this.router.navigateByUrl(takeReturnUrl(), { replaceUrl: true });
    } catch (error) {
      if (apiErrorCode(error) === 'invalid_login_token' || apiErrorCode(error) === 'validation_failed') {
        this.state.set('invalid');
        return;
      }
      this.failure.set(
        apiErrorCode(error) === 'rate_limited'
          ? 'Too many attempts. Please wait a few minutes, then try again.'
          : error instanceof HttpErrorResponse && error.status === 0
            ? "Unmasqued can't be reached. Check your connection and try again."
            : 'Something went wrong. Please try again.',
      );
      this.state.set('failed');
    }
  }
}
