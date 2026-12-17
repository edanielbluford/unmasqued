import type { Meta, StoryObj } from '@storybook/angular-vite';
import { readGrapevineFile } from '@unmasqued/legacy-import';
import { DEMO_CHARACTERS } from '../data-access/demo-characters';
import { toCharacterSheet } from '../data-access/grapevine-sheet.mapper';
import { CharacterSheetComponent } from './character-sheet.component';

/** A synthetic werewolf, read through the Grapevine importer like a real file. */
const IMPORTED_WEREWOLF = toCharacterSheet(
  readGrapevineFile(
    new TextEncoder().encode(`<?xml version="1.0"?>
<grapevine version="3">
  <werewolf name="Tamsin Greyfoot" nature="Guardian" demeanor="Judge" tribe="Children of the Tide"
            breed="Homid" auspice="Philodox" rank="Adren" pack="Breakwater" totem="Heron"
            position="Warder" rage="5" temprage="3" gnosis="4" willpower="6" tempwillpower="5"
            honor="3" glory="2" wisdom="1" temphonor="1" player="Jordan Reyes" status="Active"
            startdate="3/2/2026" lastmodified="11/1/2026">
    <experience unspent="4" earned="12">
      <entry date="4/6/2026" change="6" type="0" reason="Story attendance" earned="6" unspent="6"/>
    </experience>
    <traitlist name="Physical"><trait name="Tireless" val="3"/><trait name="Ferocious" val="2"/></traitlist>
    <traitlist name="Social"><trait name="Diplomatic" val="3"/></traitlist>
    <traitlist name="Mental"><trait name="Wise" val="3"/></traitlist>
    <traitlist name="Abilities"><trait name="Primal-Urge" val="2"/><trait name="Survival" val="2"/></traitlist>
    <traitlist name="Gifts">
      <trait name="Homid: Persuasion" note="basic"/>
      <trait name="Philodox: Truth of Gaia" note="basic"/>
      <trait name="Philodox: King of the Beasts" note="int."/>
    </traitlist>
    <traitlist name="Rites"><trait name="Rite of Cleansing"/></traitlist>
    <traitlist name="Honor"><trait name="Fair" val="2"/></traitlist>
    <traitlist name="Health Levels"><trait name="Healthy" val="2"/><trait name="Wounded" val="1"/></traitlist>
    <notes><![CDATA[Keeps the caern's tide tables.]]></notes>
  </werewolf>
</grapevine>`),
  ).characters[0]!,
  'tamsin-greyfoot',
  new Date('2026-11-13T00:00:00Z'),
);

const meta: Meta<CharacterSheetComponent> = {
  title: 'Characters/Character sheet',
  component: CharacterSheetComponent,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
  },
  args: {
    character: DEMO_CHARACTERS[0],
  },
};

export default meta;
type Story = StoryObj<CharacterSheetComponent>;

export const EvelynThorne: Story = {};

/** A non-vampire sheet: identity fields, tracks and section headings follow the character type. */
export const ImportedWerewolf: Story = {
  args: {
    character: IMPORTED_WEREWOLF,
  },
};
