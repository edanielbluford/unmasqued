import { TestBed } from '@angular/core/testing';
import { DEMO_CHARACTERS } from '../data-access/demo-characters';
import { CharacterSheetComponent } from './character-sheet.component';

describe('CharacterSheetComponent', () => {
  it('renders the sheet using the source character-section groupings', async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterSheetComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterSheetComponent);
    fixture.componentRef.setInput('character', DEMO_CHARACTERS[0]);
    await fixture.whenStable();

    const sheet = fixture.nativeElement as HTMLElement;
    expect(sheet.querySelector('h1')?.textContent).toContain('Evelyn Thorne');
    expect(sheet.textContent).toContain('Night-shift paramedic');
    expect(sheet.textContent).toContain('Identity');
    expect(sheet.textContent).toContain('Tracks & morality');
    expect(sheet.textContent).toContain('Positive traits');
    expect(sheet.textContent).toContain('Negative traits');
    expect(sheet.textContent).toContain('Physical');
    expect(sheet.textContent).toContain('Medicine');
    expect(sheet.textContent).toContain('Disciplines');
    expect(sheet.textContent).toContain('Beastcraft');
    expect(sheet.textContent).toContain('Backgrounds');
    expect(sheet.textContent).toContain('Experience history');
  });

  it('renders trait ratings and track totals accessibly', async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterSheetComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterSheetComponent);
    fixture.componentRef.setInput('character', DEMO_CHARACTERS[0]);
    await fixture.whenStable();

    const sheet = fixture.nativeElement as HTMLElement;
    expect(sheet.querySelector('[aria-label="3 trait dots"]')).not.toBeNull();
    expect(sheet.querySelector('[aria-label="8 of 15"]')).not.toBeNull();
  });

  it('mentions the permanent morality rating when it differs from the current one', async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterSheetComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterSheetComponent);
    const evelyn = DEMO_CHARACTERS[0]!;
    fixture.componentRef.setInput('character', {
      ...evelyn,
      morality: { ...evelyn.morality!, rating: { current: 5, maximum: 10, permanent: 6 } },
    });
    await fixture.whenStable();

    const card = (fixture.nativeElement as HTMLElement).querySelector('[aria-label="Morality path"]');
    expect(card?.querySelector('.morality-rating')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('5 / 10');
    expect(card?.textContent).toContain('Permanent 6');
  });

  it('shows the morality path with its rating', async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterSheetComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(CharacterSheetComponent);
    fixture.componentRef.setInput('character', DEMO_CHARACTERS[0]);
    await fixture.whenStable();

    const card = (fixture.nativeElement as HTMLElement).querySelector('[aria-label="Morality path"]');
    expect(card?.querySelector('strong')?.textContent).toBe('Humanity');
    expect(card?.querySelector('.morality-rating')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('6 / 10');
    expect(card?.querySelector('[aria-label="6 of 10"]')?.querySelectorAll('.dot.filled')).toHaveLength(6);
    // The permanent rating is mentioned only when it differs from the current one.
    expect(card?.textContent).not.toContain('Permanent');
    // Virtues are rated out of five: Self-control 4 shows four filled dots of five.
    const virtueDots = card?.querySelector('.virtues [aria-label="4 of 5"]');
    expect(virtueDots?.querySelectorAll('.dot')).toHaveLength(5);
    expect(virtueDots?.querySelectorAll('.dot.filled')).toHaveLength(4);
  });
});
