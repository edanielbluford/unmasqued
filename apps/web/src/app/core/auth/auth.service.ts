import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import type { ApiError, ApiErrorCode, MeResponse } from '@unmasqued/api-contracts';
import { firstValueFrom } from 'rxjs';

export type AuthState =
  | { readonly status: 'unknown' }
  | { readonly status: 'signedOut' }
  | { readonly status: 'signedIn'; readonly me: MeResponse };

/**
 * Who is signed in, as far as the browser knows. The session itself is an
 * HttpOnly cookie the page can't read, so this asks the API.
 *
 * Hiding things for signed-out users is only for convenience: the API checks
 * the session on every request.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly stateSignal = signal<AuthState>({ status: 'unknown' });
  private loading: Promise<MeResponse | null> | undefined;

  readonly state = this.stateSignal.asReadonly();
  readonly me = computed(() => {
    const state = this.stateSignal();
    return state.status === 'signedIn' ? state.me : null;
  });

  /**
   * The signed-in user, or null when signed out. Asks the API once and then
   * remembers. Rejects if the API can't be reached, so a later call can retry.
   */
  ensureLoaded(): Promise<MeResponse | null> {
    const state = this.stateSignal();
    if (state.status === 'signedIn') return Promise.resolve(state.me);
    if (state.status === 'signedOut') return Promise.resolve(null);
    this.loading ??= firstValueFrom(this.http.get<MeResponse>('/api/me')).then(
      (me) => {
        this.stateSignal.set({ status: 'signedIn', me });
        return me;
      },
      (error: unknown) => {
        this.loading = undefined;
        if (error instanceof HttpErrorResponse && error.status === 401) {
          this.stateSignal.set({ status: 'signedOut' });
          return null;
        }
        throw error;
      },
    );
    return this.loading;
  }

  /** Asks the API to email a sign-in link. Rejects with an HttpErrorResponse. */
  async requestLoginLink(email: string): Promise<void> {
    await firstValueFrom(this.http.post<void>('/api/auth/login-link', { email }));
  }

  /** Exchanges the token from a sign-in link for a session. */
  async completeSignIn(token: string): Promise<MeResponse> {
    const me = await firstValueFrom(this.http.post<MeResponse>('/api/auth/login', { token }));
    this.loading = undefined;
    this.stateSignal.set({ status: 'signedIn', me });
    return me;
  }

  async signOut(): Promise<void> {
    try {
      await firstValueFrom(this.http.post<void>('/api/auth/logout', {}));
    } finally {
      // Forget the user even if the request failed; the next request that
      // needs a session will find out whether it still exists.
      this.loading = undefined;
      this.stateSignal.set({ status: 'signedOut' });
    }
  }
}

/** The API's reason for a failed request, if it gave one. */
export function apiErrorCode(error: unknown): ApiErrorCode | undefined {
  if (!(error instanceof HttpErrorResponse)) return undefined;
  const body = error.error as Partial<ApiError> | null;
  return typeof body === 'object' && body !== null ? body.code : undefined;
}

/** Initials for an avatar: from the display name, or else the email address. */
export function initialsFor(me: MeResponse): string {
  const name = me.user.displayName?.trim();
  if (name) {
    const words = name.split(/\s+/);
    return ((words[0]?.[0] ?? '') + (words.length > 1 ? (words.at(-1)?.[0] ?? '') : '')).toUpperCase();
  }
  return me.user.email.slice(0, 2).toUpperCase();
}
