import { TestBed } from '@angular/core/testing';
import { ImportedCharacters } from './imported-characters';

const xmlFile = (name: string, body: string) =>
  new File([`<?xml version="1.0"?>\n<grapevine version="3">${body}</grapevine>`], name);

describe('ImportedCharacters', () => {
  let service: ImportedCharacters;

  beforeEach(() => {
    service = TestBed.inject(ImportedCharacters);
  });

  it('imports characters from a Grapevine file and gives them unique ids', async () => {
    const result = await service.importFile(
      xmlFile(
        'chronicle.gex',
        `<vampire name="Anna Kovač"/><vampire name="Anna Kovač"/><mage name="Ito"/>
         <item name="Lantern"/><player name="Bill"/>`,
      ),
    );

    expect(result).toEqual({
      ok: true,
      summary: {
        fileName: 'chronicle.gex',
        characterCount: 3,
        otherRecords: [
          { label: 'players', count: 1 },
          { label: 'items', count: 1 },
        ],
      },
    });
    expect(service.characters().map((c) => c.id)).toEqual([
      'imported-anna-kovac',
      'imported-anna-kovac-2',
      'imported-ito',
    ]);
    expect(service.getCharacter('imported-ito')?.characterType).toBe('Mage');
  });

  it('replaces the previous import and can be cleared', async () => {
    await service.importFile(xmlFile('first.gex', '<vampire name="First"/>'));
    await service.importFile(xmlFile('second.gex', '<wraith name="Second"/>'));
    expect(service.characters().map((c) => c.name)).toEqual(['Second']);
    expect(service.summary()?.fileName).toBe('second.gex');

    service.clear();
    expect(service.characters()).toEqual([]);
    expect(service.summary()).toBeNull();
  });

  it('reports files it cannot read and keeps the previous import', async () => {
    await service.importFile(xmlFile('good.gex', '<vampire name="Kept"/>'));

    const result = await service.importFile(new File(['just some text'], 'notes.txt'));

    expect(result).toEqual({
      ok: false,
      fileName: 'notes.txt',
      message: 'This is not a Grapevine game or exchange file.',
    });
    expect(service.characters().map((c) => c.name)).toEqual(['Kept']);
  });
});
