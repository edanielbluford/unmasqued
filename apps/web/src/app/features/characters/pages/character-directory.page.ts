import { NgTemplateOutlet } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DemoCharacters } from '../data-access/demo-characters';
import { ImportedCharacters } from '../data-access/imported-characters';

/** "1 character", "2 characters": every label used here forms its plural with "s". */
const plural = (count: number, label: string) => `${count} ${count === 1 ? label.replace(/s$/, '') : label}`;

type ImportStatus =
  | { state: 'idle' }
  | { state: 'reading'; fileName: string }
  | { state: 'done'; message: string }
  | { state: 'error'; message: string };

@Component({
  imports: [NgTemplateOutlet, RouterLink],
  template: `
    <section class="page">
      <div class="page-heading">
        <div>
          <p class="eyebrow">Sable Harbor Chronicle</p>
          <h1>Your characters</h1>
          <p class="intro">Pick up where your story left off.</p>
        </div>
        <span class="count"
          >{{ characters.length }} {{ characters.length === 1 ? 'character' : 'characters' }}</span
        >
      </div>

      <div class="character-list" aria-label="Your characters">
        @for (character of characters; track character.id) {
          <ng-container
            *ngTemplateOutlet="card; context: { $implicit: character }"
          ></ng-container>
        }
      </div>

      <p class="list-note">Your characters are visible to you in this demo.</p>

      <section class="import-panel" aria-labelledby="import-heading">
        <div class="import-copy">
          <p class="eyebrow">Bring your existing game</p>
          <h2 id="import-heading">Import from Grapevine</h2>
          <p>
            Open a Grapevine game (.gv3) or exchange (.gex) file, in binary or XML format, to view
            its characters. The file is read in your browser and is not uploaded. Imported characters
            are kept only until you reload or close this tab.
          </p>
        </div>
        <div class="import-actions">
          <input
            #fileInput
            id="grapevine-file"
            class="visually-hidden"
            type="file"
            accept=".gv3,.gex,.xml"
            [disabled]="status().state === 'reading'"
            (change)="onFileSelected(fileInput)"
          />
          <label class="import-button" for="grapevine-file">Choose a Grapevine file</label>
          @if (imported.summary()) {
            <button type="button" class="clear-button" (click)="clearImport()">
              Remove imported characters
            </button>
          }
        </div>
        <p
          class="import-status"
          [class.error]="status().state === 'error'"
          role="status"
          aria-live="polite"
        >
          @switch (status().state) {
            @case ('reading') {
              Reading {{ readingFileName() }}…
            }
            @case ('done') {
              {{ statusMessage() }}
            }
            @case ('error') {
              {{ statusMessage() }}
            }
          }
        </p>
      </section>

      @if (imported.summary(); as summary) {
        <section class="imported" aria-labelledby="imported-heading">
          <div class="page-heading compact">
            <div>
              <p class="eyebrow">Imported from Grapevine</p>
              <h2 id="imported-heading">{{ summary.fileName }}</h2>
            </div>
            <span class="count"
              >{{ summary.characterCount }}
              {{ summary.characterCount === 1 ? 'character' : 'characters' }}</span
            >
          </div>
          @if (imported.characters().length) {
            <div class="character-list" aria-label="Imported characters">
              @for (character of imported.characters(); track character.id) {
                <ng-container
                  *ngTemplateOutlet="card; context: { $implicit: character }"
                ></ng-container>
              }
            </div>
          } @else {
            <p class="list-note">This file has no characters.</p>
          }
        </section>
      }
    </section>

    <ng-template #card let-character>
      <a class="character-card" [routerLink]="['/games/sable-harbor/characters', character.id]">
        <span class="character-mark" aria-hidden="true">{{ initials(character.name) }}</span>
        <span class="character-copy">
          <span class="character-name">{{ character.name }}</span>
          <span class="character-meta"
            >{{ character.characterType }}
            @if (character.concept) {
              <span aria-hidden="true">·</span> {{ character.concept }}
            }
          </span>
          <span class="player-name">Played by {{ character.playerName }}</span>
        </span>
        <span class="card-trailing">
          <span class="status" [class.in-progress]="character.status !== 'Active'">{{
            character.status
          }}</span>
          <span class="arrow" aria-hidden="true">→</span>
        </span>
      </a>
    </ng-template>
  `,
  styleUrl: './character-directory.page.scss',
})
export class CharacterDirectoryPage {
  private readonly demoCharacters = inject(DemoCharacters);
  protected readonly imported = inject(ImportedCharacters);
  protected readonly characters = this.demoCharacters.getMyCharacters();
  protected readonly status = signal<ImportStatus>({ state: 'idle' });

  protected readingFileName(): string {
    const status = this.status();
    return status.state === 'reading' ? status.fileName : '';
  }

  protected statusMessage(): string {
    const status = this.status();
    return status.state === 'done' || status.state === 'error' ? status.message : '';
  }

  protected async onFileSelected(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    // Reset so choosing the same file again still triggers a change event.
    input.value = '';
    if (!file) return;

    this.status.set({ state: 'reading', fileName: file.name });
    const result = await this.imported.importFile(file);
    if (!result.ok) {
      this.status.set({ state: 'error', message: `${result.fileName} could not be imported. ${result.message}` });
      return;
    }

    const { characterCount, otherRecords, fileName } = result.summary;
    const others = otherRecords.length
      ? ` The file also has ${otherRecords.map((r) => plural(r.count, r.label)).join(', ')}, which this page does not show yet.`
      : '';
    this.status.set({
      state: 'done',
      message: `Imported ${plural(characterCount, 'characters')} from ${fileName}.${others}`,
    });
  }

  protected clearImport(): void {
    this.imported.clear();
    this.status.set({ state: 'done', message: 'Imported characters removed.' });
  }

  protected initials(name: string): string {
    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .map((part) => part[0])
      .join('');
  }
}
