import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';

/** The signed-in landing page: the games the user belongs to. */
@Component({
  imports: [RouterLink],
  template: `
    @if (me(); as me) {
      <section class="page">
        <p class="eyebrow">Signed in as {{ me.user.displayName ?? me.user.email }}</p>
        <h1>Your games</h1>

        @if (me.memberships.length > 0) {
          <ul class="game-list" aria-label="Your games">
            @for (membership of me.memberships; track membership.gameId) {
              <li class="game-card">
                <strong>{{ membership.gameTitle }}</strong>
                <span class="role">{{ membership.role === 'storyteller' ? 'Storyteller' : 'Player' }}</span>
              </li>
            }
          </ul>
        } @else {
          <div class="empty" role="status">
            <h2>You're not in any games yet</h2>
            <p>
              Soon you'll be able to create a game from a Grapevine file here, or join one from an
              invitation your storyteller sends.
            </p>
            <a routerLink="/demo/characters">Explore the demo chronicle</a>
          </div>
        }
      </section>
    }
  `,
  styles: `
    .page {
      width: min(100% - 2rem, 860px);
      margin: 0 auto;
      padding: clamp(2.5rem, 7vw, 5rem) 0;
    }
    .eyebrow {
      margin: 0 0 0.6rem;
      color: var(--accent);
      font-size: 0.7rem;
      font-weight: 750;
      letter-spacing: 0.13em;
      text-transform: uppercase;
      overflow-wrap: anywhere;
    }
    h1 {
      margin: 0 0 2rem;
      font-size: clamp(2.25rem, 7vw, 3.5rem);
      letter-spacing: -0.045em;
      line-height: 1.05;
    }
    .game-list {
      display: grid;
      gap: 0.85rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .game-card,
    .empty {
      border: 1px solid var(--line);
      border-radius: 1rem;
      background: var(--surface);
    }
    .game-card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      padding: 1.1rem 1.2rem;
    }
    .role {
      color: var(--muted);
      font-size: 0.8rem;
      font-weight: 650;
    }
    .empty {
      padding: clamp(1.5rem, 5vw, 2.5rem);
    }
    .empty h2 {
      margin-bottom: 0.5rem;
      font-size: 1.5rem;
    }
    .empty p {
      color: var(--muted);
      line-height: 1.55;
    }
    .empty a {
      color: #715c3c;
      font-weight: 700;
    }
  `,
})
export class HomePage {
  protected readonly me = inject(AuthService).me;
}
