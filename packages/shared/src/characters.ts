/** The cast. Looks are drawn in apps/client/src/art, voices in apps/client/src/audio. */
export interface CharacterInfo {
  id: string;
  name: string;
  act: string;
  color: string;
  /** Readable on dark backgrounds. */
  bright: string;
  /** What they belt out when they win the light. */
  lyric: string;
  /** Base pitch in Hz and vocal style for the synthesised voice. */
  voice: { pitch: number; style: 'opera' | 'rock' | 'croak' | 'robot' | 'folk' };
}

export const CHARACTERS: readonly CharacterInfo[] = [
  { id: 'rosalba', name: 'Diva Rosalba', act: 'Coloratura catastrophe', color: '#f0408f', bright: '#ff7ab5', lyric: 'La-la-LAAAA!', voice: { pitch: 523, style: 'opera' } },
  { id: 'bombo', name: 'Maestro Bombo', act: 'Conducts with his elbows', color: '#e2362b', bright: '#ff6f62', lyric: 'Bom-bom-BOOOM!', voice: { pitch: 131, style: 'opera' } },
  { id: 'helga', name: 'Helga Highnote', act: 'Shatters glasses, plates, records', color: '#f5b81c', bright: '#ffd35c', lyric: 'HO-yo-to-HEEEY!', voice: { pitch: 392, style: 'opera' } },
  { id: 'dex', name: 'Disco Dex', act: 'Never left 1977', color: '#8f43e8', bright: '#bb86ff', lyric: 'Ooh-ooh, YEAAAH!', voice: { pitch: 262, style: 'folk' } },
  { id: 'riff', name: 'Riff Razor', act: 'Three chords, zero apologies', color: '#86c918', bright: '#b4f043', lyric: 'RAAAAAWK!', voice: { pitch: 196, style: 'rock' } },
  { id: 'shanty', name: 'Captain Shanty', act: 'Lost at C sharp', color: '#2b6be4', bright: '#74a5ff', lyric: 'Yo-ho-HOOO!', voice: { pitch: 147, style: 'folk' } },
  { id: 'yara', name: 'Yodel Yara', act: 'Echoes for hire', color: '#f0711a', bright: '#ff9c57', lyric: 'Yodel-ay-HEE!', voice: { pitch: 440, style: 'folk' } },
  { id: 'count', name: 'Count Crescendo', act: 'Gets louder after dark', color: '#8d95b8', bright: '#ccd3f2', lyric: 'Bleh-la-LAAAH!', voice: { pitch: 165, style: 'opera' } },
  { id: 'bolt', name: 'Tenor-Tron 9', act: 'Autotune, but the whole body', color: '#12b8c9', bright: '#5fe9f5', lyric: 'BEEP-boop-DAAA!', voice: { pitch: 220, style: 'robot' } },
  { id: 'ribbit', name: 'Sir Ribbit', act: 'Has a person in his throat', color: '#1f9d55', bright: '#5ddb92', lyric: 'Rib-bit-BIIIIT!', voice: { pitch: 110, style: 'croak' } },
];

const byId = new Map(CHARACTERS.map((c) => [c.id, c]));
export const isCharacterId = (id: unknown): id is string => typeof id === 'string' && byId.has(id);
export const getCharacter = (id: string): CharacterInfo => byId.get(id) ?? CHARACTERS[0]!;

export const BOT_NAMES = [
  'Vibrato', 'Falsetto', 'Kazoo', 'Tremolo', 'Hum Drum', 'Off-Key Lee', 'Encore', 'Mic Drop',
  'Do-Re-Mia', 'Bravo', 'Soundcheck', 'Jazz Hans',
] as const;
