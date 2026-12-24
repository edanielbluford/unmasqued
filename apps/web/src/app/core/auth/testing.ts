import type { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import type { MeResponse } from '@unmasqued/api-contracts';

/** A signed-in player, for tests. */
export const MARA: MeResponse = {
  user: { id: 'u1', email: 'mara@example.com', displayName: null },
  memberships: [{ gameId: 'g1', gameTitle: 'Sable Harbor', role: 'player' }],
};

export const UNAUTHENTICATED = {
  body: { statusCode: 401, code: 'unauthenticated', message: 'Sign in to continue.' },
  init: { status: 401, statusText: 'Unauthorized' },
} as const;

/** Waits for the app to make a request (guards and pages make them asynchronously). */
export async function nextRequest(
  http: HttpTestingController,
  match: { method: string; url: string },
): Promise<TestRequest> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const [found] = http.match(match);
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`The app made no ${match.method} ${match.url} request`);
}
