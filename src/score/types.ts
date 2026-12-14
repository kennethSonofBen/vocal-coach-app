/** A parsed score: the shared data model for playback, scoring and looping. */
export interface Score {
  title?: string;
  parts: Part[];
  measures: Measure[];
  tempos: TempoMark[];
}

export interface Part {
  id: string;
  name: string;
  notes: Note[];
}

export interface Note {
  /** Sounding pitch as an integer MIDI note number. */
  midi: number;
  /** Start from the beginning of the score, in quarter notes. */
  startQuarter: number;
  /** Duration in quarter notes, with ties already merged. */
  durationQuarter: number;
  /** Index into `Score.measures`. */
  measureIndex: number;
  voice: string;
  staff: number;
  chord: boolean;
  lyrics: Lyric[];
}

export interface Lyric {
  verse: string;
  text: string;
  syllabic?: 'single' | 'begin' | 'middle' | 'end';
}

export interface TimeSignature {
  beats: number;
  beatType: number;
}

export interface Measure {
  index: number;
  /** The printed measure number, e.g. "0" for a pickup or "12a". */
  number: string;
  startQuarter: number;
  durationQuarter: number;
  timeSignature?: TimeSignature;
}

export interface TempoMark {
  startQuarter: number;
  bpm: number;
}
