import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { MeResponse } from '@unmasqued/api-contracts';
import { AuthService, initialsFor } from './auth.service';
import { MARA, UNAUTHENTICATED } from './testing';

describe('AuthService', () => {
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('asks the API who is signed in, once', async () => {
    const first = auth.ensureLoaded();
    const second = auth.ensureLoaded();
    http.expectOne({ method: 'GET', url: '/api/me' }).flush(MARA);

    expect(await first).toEqual(MARA);
    expect(await second).toEqual(MARA);
    expect(await auth.ensureLoaded()).toEqual(MARA);
    expect(auth.me()).toEqual(MARA);
  });

  it('treats 401 as signed out', async () => {
    const loaded = auth.ensureLoaded();
    http.expectOne('/api/me').flush(UNAUTHENTICATED.body, UNAUTHENTICATED.init);

    expect(await loaded).toBeNull();
    expect(auth.state()).toEqual({ status: 'signedOut' });
  });

  it('rejects when the API is unreachable, and tries again next time', async () => {
    const loaded = auth.ensureLoaded();
    http.expectOne('/api/me').error(new ProgressEvent('error'));
    await expect(loaded).rejects.toBeTruthy();
    expect(auth.state()).toEqual({ status: 'unknown' });

    const retried = auth.ensureLoaded();
    http.expectOne('/api/me').flush(MARA);
    expect(await retried).toEqual(MARA);
  });

  it('requests a sign-in link', async () => {
    const sent = auth.requestLoginLink('mara@example.com');
    const call = http.expectOne({ method: 'POST', url: '/api/auth/login-link' });
    expect(call.request.body).toEqual({ email: 'mara@example.com' });
    call.flush(null, { status: 204, statusText: 'No Content' });

    await expect(sent).resolves.toBeUndefined();
  });

  it('completes sign-in and remembers the user', async () => {
    const done = auth.completeSignIn('t'.repeat(43));
    const call = http.expectOne({ method: 'POST', url: '/api/auth/login' });
    expect(call.request.body).toEqual({ token: 't'.repeat(43) });
    call.flush(MARA);

    expect(await done).toEqual(MARA);
    expect(auth.state()).toEqual({ status: 'signedIn', me: MARA });
  });

  it('forgets the user on sign-out, even if the request fails', async () => {
    const signIn = auth.completeSignIn('t'.repeat(43));
    http.expectOne('/api/auth/login').flush(MARA);
    await signIn;

    const signedOut = auth.signOut();
    http.expectOne({ method: 'POST', url: '/api/auth/logout' }).error(new ProgressEvent('error'));

    await expect(signedOut).rejects.toBeTruthy();
    expect(auth.me()).toBeNull();
    expect(auth.state()).toEqual({ status: 'signedOut' });
  });
});

describe('initialsFor', () => {
  const withName = (displayName: string | null, email = 'mara@example.com'): MeResponse => ({
    user: { id: 'u', email, displayName },
    memberships: [],
  });

  it.each([
    [withName('Mara Vale'), 'MV'],
    [withName('Mara  de la Vale'), 'MV'],
    [withName('Cher'), 'C'],
    [withName(null, 'rowan@example.com'), 'RO'],
    [withName('  ', 'rowan@example.com'), 'RO'],
  ])('%#: gives %s', (me, initials) => {
    expect(initialsFor(me)).toBe(initials);
  });
});
