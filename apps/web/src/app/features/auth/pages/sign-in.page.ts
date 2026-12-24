import { Component, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { apiErrorCode, AuthService } from '../../../core/auth/auth.service';

type SignInState =
  | { readonly step: 'enterEmail'; readonly error?: string }
  | { readonly step: 'sending' }
  | { readonly step: 'sent'; readonly email: string };

@Component({
  imports: [RouterLink],
  template: `
    <section class="auth-page">
      <div class="auth-card">
        @switch (state().step) {
          @case ('sent') {
            <p class="eyebrow">Check your email</p>
            <h1>Your link is on its way</h1>
            <p class="lede" role="status">
              We sent a sign-in link to <strong>{{ sentTo() }}</strong>. It works once and expires in
              15 minutes.
            </p>
            <p class="hint">
              Open it on this device to continue. Nothing there? Check your spam folder, or try again
              in a minute.
            </p>
            <button class="secondary" type="button" (click)="startOver()">Use a different address</button>
          }
          @default {
            <p class="eyebrow">Welcome to Unmasqued</p>
            <h1>Sign in</h1>
            <p class="lede">
              Enter your email address and we'll send you a link to sign in. There's no password to
              remember. If you're new, the link creates your account.
            </p>
            <form (submit)="submit($event, email.value)" novalidate>
              <label for="sign-in-email">Email address</label>
              <input
                #email
                id="sign-in-email"
                name="email"
                type="email"
                autocomplete="email"
                inputmode="email"
                required
                maxlength="320"
                [value]="lastEmail()"
                [attr.aria-invalid]="errorMessage() ? 'true' : null"
                [attr.aria-describedby]="errorMessage() ? 'sign-in-error' : null"
              />
              @if (errorMessage(); as message) {
                <p class="error" id="sign-in-error" role="alert">{{ message }}</p>
              }
              <button type="submit" [disabled]="state().step === 'sending'">
                {{ state().step === 'sending' ? 'Sending…' : 'Email me a sign-in link' }}
              </button>
            </form>
          }
        }
      </div>
      <p class="aside">Just looking? <a routerLink="/demo/characters">Try the demo</a> without an account.</p>
    </section>
  `,
  styleUrl: './auth-page.scss',
})
export class SignInPage {
  private readonly auth = inject(AuthService);

  protected readonly state = signal<SignInState>({ step: 'enterEmail' });
  protected readonly lastEmail = signal('');

  protected sentTo(): string {
    const state = this.state();
    return state.step === 'sent' ? state.email : '';
  }

  protected errorMessage(): string | undefined {
    const state = this.state();
    return state.step === 'enterEmail' ? state.error : undefined;
  }

  protected async submit(event: Event, value: string): Promise<void> {
    event.preventDefault();
    const email = value.trim();
    this.lastEmail.set(email);
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) {
      this.state.set({ step: 'enterEmail', error: 'Enter an email address, such as name@example.com.' });
      return;
    }
    this.state.set({ step: 'sending' });
    try {
      await this.auth.requestLoginLink(email);
      this.state.set({ step: 'sent', email });
    } catch (error) {
      this.state.set({ step: 'enterEmail', error: signInErrorMessage(error) });
    }
  }

  protected startOver(): void {
    this.state.set({ step: 'enterEmail' });
  }
}

function signInErrorMessage(error: unknown): string {
  switch (apiErrorCode(error)) {
    case 'validation_failed':
      return 'Enter an email address, such as name@example.com.';
    case 'rate_limited':
      return "That's a lot of sign-in links. Please wait a few minutes, then try again.";
    case 'email_unavailable':
      return "We couldn't send the email just now. Please try again in a few minutes.";
  }
  if (error instanceof HttpErrorResponse && error.status === 0) {
    return "Unmasqued can't be reached. Check your connection and try again.";
  }
  return 'Something went wrong. Please try again.';
}
