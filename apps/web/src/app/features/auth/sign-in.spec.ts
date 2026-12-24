import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { App } from '../../app';
import { routes } from '../../app.routes';
import { MARA, UNAUTHENTICATED, nextRequest } from '../../core/auth/testing';
import { CompleteSignInPage } from './pages/complete-sign-in.page';
import { SignInPage } from './pages/sign-in.page';

const TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ';

describe('signing in', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function signedOutAt(url: string, harness: RouterTestingHarness) {
    const navigation = harness.navigateByUrl(url);
    (await nextRequest(http, { method: 'GET', url: '/api/me' })).flush(UNAUTHENTICATED.body, UNAUTHENTICATED.init);
    await navigation;
    await harness.fixture.whenStable();
  }

  function typeEmail(page: HTMLElement, value: string) {
    page.querySelector<HTMLInputElement>('input[type="email"]')!.value = value;
    page.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  }

  it('sends signed-out visitors to the sign-in page', async () => {
    const harness = await RouterTestingHarness.create();

    await signedOutAt('/', harness);

    expect(TestBed.inject(Router).url).toBe('/sign-in');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Sign in');
    expect(localStorage.getItem('unmasqued.returnUrl')).toBe('/');
  });

  it('emails a link and says where it went', async () => {
    const harness = await RouterTestingHarness.create();
    await signedOutAt('/sign-in', harness);
    const page = harness.routeNativeElement!;

    typeEmail(page, '  mara@example.com ');
    const call = await nextRequest(http, { method: 'POST', url: '/api/auth/login-link' });
    expect(call.request.body).toEqual({ email: 'mara@example.com' });
    call.flush(null, { status: 204, statusText: 'No Content' });
    await vi.waitFor(() => expect(page.querySelector('h1')?.textContent).toContain('Your link is on its way'));

    expect(page.querySelector('[role="status"]')?.textContent).toContain('mara@example.com');

    page.querySelector<HTMLButtonElement>('button.secondary')!.click();
    await harness.fixture.whenStable();
    expect(page.querySelector<HTMLInputElement>('input[type="email"]')?.value).toBe('mara@example.com');
  });

  it('checks the address before sending anything', async () => {
    const harness = await RouterTestingHarness.create();
    await signedOutAt('/sign-in', harness);
    const page = harness.routeNativeElement!;

    typeEmail(page, 'mara');
    await harness.fixture.whenStable();

    expect(page.querySelector('[role="alert"]')?.textContent).toContain('Enter an email address');
    expect(page.querySelector('input')?.getAttribute('aria-invalid')).toBe('true');
    http.expectNone('/api/auth/login-link');
  });

  it.each([
    [429, 'rate_limited', 'Please wait a few minutes'],
    [503, 'email_unavailable', "We couldn't send the email"],
  ])('explains a %i response', async (status, code, message) => {
    const harness = await RouterTestingHarness.create();
    await signedOutAt('/sign-in', harness);
    const page = harness.routeNativeElement!;

    typeEmail(page, 'mara@example.com');
    (await nextRequest(http, { method: 'POST', url: '/api/auth/login-link' })).flush(
      { statusCode: status, code, message: 'from the API' },
      { status, statusText: 'Error' },
    );

    await vi.waitFor(() => expect(page.querySelector('[role="alert"]')?.textContent).toContain(message));
  });

  it('sends signed-in users from the sign-in page to their games', async () => {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/sign-in');
    (await nextRequest(http, { method: 'GET', url: '/api/me' })).flush(MARA);
    await navigation;

    expect(TestBed.inject(Router).url).toBe('/');
    expect(harness.routeNativeElement?.textContent).toContain('Sable Harbor');
  });

  it('finishes signing in from the emailed link, after a click', async () => {
    localStorage.setItem('unmasqued.returnUrl', '/');
    const harness = await RouterTestingHarness.create();
    const router = TestBed.inject(Router);
    await harness.navigateByUrl(`/sign-in/complete#token=${TOKEN}`, CompleteSignInPage);
    await harness.fixture.whenStable();

    // The token leaves the address bar, and nothing is sent until the click.
    expect(router.url).toBe('/sign-in/complete');
    http.expectNone('/api/auth/login');

    harness.routeNativeElement!.querySelector<HTMLButtonElement>('button')!.click();
    const call = await nextRequest(http, { method: 'POST', url: '/api/auth/login' });
    expect(call.request.body).toEqual({ token: TOKEN });
    call.flush(MARA);

    await vi.waitFor(() => expect(router.url).toBe('/'));
    await harness.fixture.whenStable();
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Your games');
    expect(harness.routeNativeElement?.textContent).toContain('Player');
    expect(localStorage.getItem('unmasqued.returnUrl')).toBeNull();
  });

  it('explains a used or expired link', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/sign-in/complete#token=${TOKEN}`, CompleteSignInPage);
    await harness.fixture.whenStable();

    harness.routeNativeElement!.querySelector<HTMLButtonElement>('button')!.click();
    (await nextRequest(http, { method: 'POST', url: '/api/auth/login' })).flush(
      { statusCode: 400, code: 'invalid_login_token', message: 'expired' },
      { status: 400, statusText: 'Bad Request' },
    );

    await vi.waitFor(() =>
      expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain("This link can't be used"),
    );
    expect(harness.routeNativeElement?.querySelector('a[href="/sign-in"]')).not.toBeNull();
  });

  it.each(['/sign-in/complete', '/sign-in/complete#token=short', '/sign-in/complete#other=1'])(
    'explains a link without a usable token: %s',
    async (url) => {
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl(url, CompleteSignInPage);
      await harness.fixture.whenStable();

      expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain("This link can't be used");
      http.expectNone('/api/auth/login');
    },
  );

  it('keeps the demo open without an account', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/demo/characters');

    expect(harness.routeNativeElement?.textContent).toContain('Evelyn Thorne');
    http.expectNone('/api/me');
  });

  it('shows the sign-in page with a link to the demo', async () => {
    const harness = await RouterTestingHarness.create();
    await signedOutAt('/sign-in', harness);

    expect(harness.routeDebugElement?.componentInstance).toBeInstanceOf(SignInPage);
    expect(harness.routeNativeElement?.querySelector('a[href="/demo/characters"]')).not.toBeNull();
  });
});

describe('the header', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('shows the signed-in user and signs them out', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    (await nextRequest(http, { method: 'GET', url: '/api/me' })).flush(MARA);
    await router.navigateByUrl('/');
    await fixture.whenStable();
    const header: HTMLElement = fixture.nativeElement.querySelector('header');

    expect(header.textContent).toContain('mara@example.com');
    expect(header.querySelector('.profile-avatar')?.textContent).toBe('MA');
    expect(header.textContent).not.toContain('DEMO CHRONICLE');
    expect(fixture.nativeElement.querySelector('.demo-notice')).toBeNull();

    header.querySelector<HTMLButtonElement>('.sign-out')!.click();
    (await nextRequest(http, { method: 'POST', url: '/api/auth/logout' })).flush(null, {
      status: 204,
      statusText: 'No Content',
    });

    await vi.waitFor(() => expect(router.url).toBe('/sign-in'));
    await fixture.whenStable();
    expect(header.textContent).not.toContain('mara@example.com');
  });

  it('marks the demo, and offers sign-in there', async () => {
    const fixture = TestBed.createComponent(App);
    (await nextRequest(http, { method: 'GET', url: '/api/me' })).flush(UNAUTHENTICATED.body, UNAUTHENTICATED.init);
    await TestBed.inject(Router).navigateByUrl('/demo/characters');
    await fixture.whenStable();
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector('header')?.textContent).toContain('DEMO CHRONICLE');
    expect(element.querySelector('.demo-notice')?.textContent).toContain('Sample data only');
    expect(element.querySelector('header a[href="/sign-in"]')).not.toBeNull();
  });
});
