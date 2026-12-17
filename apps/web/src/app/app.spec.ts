import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';
import { CharacterDirectoryPage } from './features/characters/pages/character-directory.page';
import { CharacterDetailPage } from './features/characters/pages/character-detail.page';

describe('character routes', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes)],
    });
  });

  it('lists the demo player characters and links to their sheets', async () => {
    const harness = await RouterTestingHarness.create();
    const directory = await harness.navigateByUrl(
      '/games/sable-harbor/characters',
      CharacterDirectoryPage,
    );

    const directoryElement = harness.routeNativeElement;
    expect(directoryElement?.querySelectorAll('.character-card')).toHaveLength(1);
    expect(directoryElement?.textContent).toContain('Evelyn Thorne');
    expect(directoryElement?.textContent).not.toContain('Rowan Pike');
    expect(directoryElement?.querySelector('a[href*="evelyn-thorne"]')).not.toBeNull();
  });

  it('imports characters from a Grapevine file and opens their sheets', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/games/sable-harbor/characters', CharacterDirectoryPage);
    const page = harness.routeNativeElement!;

    const input = page.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(
      [
        `<?xml version="1.0"?>
        <grapevine version="3">
          <werewolf name="Grey Fang" tribe="Silver Fangs" auspice="Philodox" rage="5" player="Kim" status="Active">
            <traitlist name="Gifts"><trait name="Truth of Gaia" note="basic"/></traitlist>
          </werewolf>
          <item name="Klaive"/>
        </grapevine>`,
      ],
      'pack.gex',
    );
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(page.querySelector('[role="status"]')?.textContent).toContain('Imported'));
    await harness.fixture.whenStable();

    expect(page.querySelector('[role="status"]')?.textContent).toContain(
      'Imported 1 character from pack.gex. The file also has 1 item, which this page does not show yet.',
    );
    const imported = page.querySelector('[aria-label="Imported characters"]')!;
    expect(imported.textContent).toContain('Grey Fang');
    expect(imported.textContent).toContain('Werewolf');
    // The demo list is unchanged.
    expect(page.querySelectorAll('[aria-label="Your characters"] .character-card')).toHaveLength(1);

    imported.querySelector<HTMLAnchorElement>('a[href$="/imported-grey-fang"]')!.click();
    await harness.fixture.whenStable();
    const sheet = harness.routeNativeElement!;
    expect(sheet.querySelector('h1')?.textContent).toContain('Grey Fang');
    expect(sheet.textContent).toContain('Tribe');
    expect(sheet.textContent).toContain('Gifts');
    expect(sheet.textContent).toContain('Truth of Gaia');
    expect(sheet.textContent).not.toContain('Blood bonds');
  });

  it('explains why a file could not be imported', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/games/sable-harbor/characters', CharacterDirectoryPage);
    const page = harness.routeNativeElement!;

    const input = page.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', {
      value: [new File(['not grapevine'], 'notes.txt')],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(page.querySelector('.import-status.error')).not.toBeNull());

    expect(page.querySelector('[role="status"]')?.textContent).toContain(
      'notes.txt could not be imported. This is not a Grapevine game or exchange file.',
    );
    expect(page.querySelector('[aria-label="Imported characters"]')).toBeNull();
  });

  it('opens a character sheet and handles unknown character IDs', async () => {
    const harness = await RouterTestingHarness.create();
    const router = TestBed.inject(Router);

    await harness.navigateByUrl(
      '/games/sable-harbor/characters/evelyn-thorne',
      CharacterDetailPage,
    );
    expect(harness.routeNativeElement?.textContent).toContain('Evelyn Thorne');
    expect(harness.routeNativeElement?.textContent).toContain('Medicine');

    await router.navigateByUrl('/games/sable-harbor/characters/missing-character');
    await harness.fixture.whenStable();
    expect(harness.routeNativeElement?.textContent).toContain("We couldn't find that character.");
  });
});
