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
  /** Written stem direction; set only for `up` or `down`. */
  stem?: 'up' | 'down';
  lyrics: Lyric[];
  /** A breath mark or caesura follows the note (VC-039); set only when there is one. */
  breathAfter?: true;
  /** The written note this one comes from (VC-046): the part's index in `<part-list>` order and
   * the note's index among the part's listed notes (pitched, not rest, cue or grace, tie stops
   * included, in document order), as VC-043's `PitchNote.index`. A tie chain's first note. */
  fileRef?: { partIndex: number; noteIndex: number };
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
  /** Repeat and jump marks of a written measure; set only when there is at least one. */
  marks?: RepeatMarks;
  /** In a performed (unrolled) score: index of the written measure this one copies. */
  writtenIndex?: number;
  /** In a performed score: 1-based count of how often the written measure has been played. */
  pass?: number;
}

/** Repeat signs, voltas and `<sound>` jumps of one measure. */
export interface RepeatMarks {
  forwardRepeat?: boolean;
  backwardRepeat?: { times: number };
  /** Ending numbers of a volta that starts in this measure. */
  endingStart?: number[];
  /** A volta ends in this measure. */
  endingStop?: boolean;
  segno?: string;
  coda?: string;
  tocoda?: string;
  dalsegno?: string;
  dacapo?: boolean;
  fine?: boolean;
}

export interface TempoMark {
  startQuarter: number;
  bpm: number;
}
