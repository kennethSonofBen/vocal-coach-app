import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { ScoreParseError } from '../../score/errors.ts';
import { isZip, loadScoreFile, stripExtension } from '../../score/loadScoreFile.ts';
import { OmrError, scanSheetMusic } from '../../score/omrClient.ts';
import { partLabel } from '../../score/partLabel.ts';
import {
  getBrowserScanStore,
  hashFile,
  type SavedScan,
  type SavedScanInfo,
  type ScanStore,
} from '../../score/scanStore.ts';
import type { Score } from '../../score/types.ts';
import { shareLyrics } from '../../score/shareLyrics.ts';
import { splitVoiceParts } from '../../score/splitVoices.ts';
import { unrollScore } from '../../score/unroll.ts';
import { partVoices, voiceLabel } from '../../score/voices.ts';
import { downloadFile } from './downloadFile.ts';
import { LyricEditor } from './LyricEditor.tsx';
import { PitchEditor } from './PitchEditor.tsx';
import { RevertScanDialog } from './RevertScanDialog.tsx';
import { ScoreDetailsEditor } from './ScoreDetailsEditor.tsx';

export interface ScorePickerProps {
  /** Called when a part is selected (by the user, or automatically for a single-part score), and
   * when a voice of it is picked. `voice` undefined means all voices. */
  onSelect?: (score: Score, partId: string, voice?: string) => void;
  /** Called when a new valid file is loaded, before any automatic selection. */
  onClear?: () => void;
  /** Base URL of the OMR service used by "Scan sheet music". Without it, scanning is disabled. */
  omrUrl?: string;
  /** Where recent scans are kept. Defaults to the browser's IndexedDB; `null` turns it off. */
  scanStore?: ScanStore | null;
  /** Called each time a score is shown (VC-046), after `onClear`, with the bytes the editors
   * edit and a save that works like the "Edit notes" dialog's: it replaces the scan's Recent
   * scans entry, or applies the bytes to the opened file, keeping the current part and voice. */
  onEditTarget?: (target: EditTarget) => void;
}

/** What the lane editor edits (VC-046): the loaded score's current bytes and how to save them. */
export interface EditTarget {
  bytes: Uint8Array;
  save: (bytes: Uint8Array) => void;
}

const FALLBACK_HINT =
  'Convert your PDF or photo to .mxl with Audiveris or MuseScore and open it above.';
const NO_SERVICE_NOTE = `Scanning needs an OMR service (see omr-service/README.md). Meanwhile, convert your PDF or photo to .mxl with Audiveris or MuseScore and open it above.`;
const SCANNED_NOTICE =
  'Scanned score: notes, rhythms and lyrics may be wrong. Check them against the original.';
const REUSED_NOTICE =
  'Opened your saved scan of this file. To scan it again, remove it from Recent scans.';
const SAVED_NOTE = 'Your lyric changes are saved.';
const DETAILS_SAVED_NOTE = 'Your part name and tempo changes are saved.';
const NOTES_SAVED_NOTE = 'Your note changes are saved.';
const REVERTED_NOTE = 'Reverted to the original scan.';
const APPLIED_NOTE = 'Changes applied. Use Download score to keep the edited file.';
const NOT_SAVED_NOTE =
  'Your changes could not be saved in Recent scans. Use Download .mxl to keep them.';

function errorMessage(error: unknown): string {
  return error instanceof ScoreParseError ? error.message : 'This file could not be opened.';
}

function scanErrorMessage(error: unknown): string {
  return error instanceof OmrError ? error.message : 'This file could not be scanned.';
}

const isAbort = (error: unknown) =>
  typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';

/** The entry with `savedAt` set to now. */
const stamped = (scan: Omit<SavedScan, 'savedAt'>): SavedScan => ({ ...scan, savedAt: Date.now() });

/** An id for entries whose source file could not be hashed. */
const randomId = () =>
  (globalThis as { crypto?: Partial<Crypto> }).crypto?.randomUUID?.() ??
  `scan-${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** The scanned bytes as a file named after the source, `.mxl` for a zip, else `.musicxml`. */
const scanResultFile = (bytes: ArrayBuffer, stem: string) =>
  new File([bytes], `${stem}.${isZip(new Uint8Array(bytes)) ? 'mxl' : 'musicxml'}`);

/** How long a scan waits for the store to save and re-list before it is shown anyway. */
const SAVE_WAIT_MS = 500;

/** A score loaded and ready to show: written (for labels) and performed (repeats expanded). */
interface Prepared {
  written: Score;
  unrolled: Score;
}

/** The Recent scans entry of the loaded scan: an edit replaces it, keeping the scan's bytes in
 * `original` (VC-045). */
type ScanEntry = Omit<SavedScan, 'savedAt'>;

/** The part and voice to select again when an edited scan is shown. */
interface Keep {
  partId: string | undefined;
  voice: string | undefined;
}

/** Which editor is open: lyrics (VC-041), part names and tempo (VC-044) or pitches (VC-043). */
type EditorKind = 'lyrics' | 'details' | 'notes';

/** Which dialog is open: an editor, or the "Revert to scan" confirmation (VC-045). */
type OpenDialog = EditorKind | 'revert';

/** The outcome of the last save: which editor saved, a revert, that saving failed, or an edit
 * applied to an opened file (VC-048). */
type SavedState = EditorKind | 'reverted' | 'failed' | 'applied';

/** A score opened with "Open score": its name as picked and its current bytes (VC-048). */
interface OpenedFile {
  name: string;
  bytes: ArrayBuffer;
}

/** A new Recent scans list to show; undefined `recent` means the list is empty. */
interface ListUpdate {
  recent: SavedScanInfo[] | undefined;
}

/** Loads a score file and prepares it for display; throws on parse errors. */
async function prepare(file: File): Promise<Prepared> {
  const loaded = await loadScoreFile(file);
  // Split before unrolling, so the written and performed scores share part ids.
  const written = splitVoiceParts(shareLyrics(loaded));
  return { written, unrolled: unrollScore(written) };
}

/** Decorative icon of the "Open score" card. */
const ScoreIcon = () => (
  <svg className="open-card__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path
      d="M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** Decorative icon of the "Scan sheet music" card. */
const ScanIcon = () => (
  <svg className="open-card__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path
      d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

/** Opens a MusicXML score and lets the user pick the part they will sing. */
export function ScorePicker({
  onSelect,
  onClear,
  omrUrl,
  scanStore = getBrowserScanStore(),
  onEditTarget,
}: ScorePickerProps) {
  /** The written score, used for the labels. */
  const [score, setScore] = useState<Score>();
  /** The score in performed order (repeats expanded), passed to `onSelect`. */
  const [performed, setPerformed] = useState<Score>();
  const [partId, setPartId] = useState<string>();
  const [voice, setVoice] = useState<string>();
  const [error, setError] = useState<string>();
  /** True while a scan request is running. */
  const [scanning, setScanning] = useState(false);
  /** True when the loaded score came from a scan. */
  const [scanned, setScanned] = useState(false);
  /** The loaded file, offered as "Download .mxl" for a scan and "Download score" otherwise. */
  const [currentFile, setCurrentFile] = useState<File>();
  /** The opened file (name and current bytes), which the editors edit when no scan is loaded. */
  const [openedFile, setOpenedFile] = useState<OpenedFile>();
  /** Saved scans, newest first; undefined when unavailable or empty. */
  const [recent, setRecent] = useState<SavedScanInfo[]>();
  /** True when the loaded score is a saved scan reused for the same source file. */
  const [reusedNotice, setReusedNotice] = useState(false);
  /** The loaded scan's entry (id, name and current bytes), which "Edit lyrics" edits. */
  const [scanEntry, setScanEntry] = useState<ScanEntry>();
  /** The dialog that is open, if any. */
  const [editing, setEditing] = useState<OpenDialog>();
  /** The outcome of the last edit save, shown in the status slot. */
  const [saved, setSaved] = useState<SavedState>();
  const editButton = useRef<HTMLButtonElement>(null);
  const detailsButton = useRef<HTMLButtonElement>(null);
  const notesButton = useRef<HTMLButtonElement>(null);
  const revertButton = useRef<HTMLButtonElement>(null);
  /** Saves lane edits with the latest render's entry, file, part and voice (VC-046). */
  const laneSave = useRef<(bytes: Uint8Array) => void>(() => {});
  const listCount = useRef(0);
  const loadCount = useRef(0);
  const scanAbort = useRef<AbortController>(undefined);
  const radioName = useId();
  const voiceRadioName = useId();
  const recentHeadingId = useId();
  const openDescId = useId();
  const scanDescId = useId();

  // Picking a part (again) resets the voice to "All voices".
  const select = (loaded: Score, id: string) => {
    setPartId(id);
    setVoice(undefined);
    onSelect?.(loaded, id);
  };

  const selectVoice = (loaded: Score, id: string, picked: string | undefined) => {
    setVoice(picked);
    if (picked === undefined) onSelect?.(loaded, id);
    else onSelect?.(loaded, id, picked);
  };

  /** Shows the store's entries; only the latest request's answer is applied. */
  const refreshRecent = useCallback(() => {
    if (!scanStore) return;
    const request = ++listCount.current;
    scanStore.list().then(
      (infos) => {
        if (request === listCount.current) setRecent(infos.length > 0 ? infos : undefined);
      },
      () => {
        if (request === listCount.current) setRecent(undefined);
      },
    );
  }, [scanStore]);

  // A later refresh (e.g. after a store change) supersedes an earlier one.
  useEffect(refreshRecent, [refreshRecent]);

  /**
   * Saves (or re-saves with a new `savedAt`) and re-reads the list, waiting at most
   * SAVE_WAIT_MS. Resolves with the new list, or undefined when the list should stay as it is
   * (no store, a failed `put` or `list`, the wait ran out, or a newer list request started). A
   * list that arrives after the wait is applied on its own if no newer list request started.
   */
  const saveAndList = (scan: SavedScan): Promise<ListUpdate | undefined> => {
    if (!scanStore) return Promise.resolve(undefined);
    const request = ++listCount.current;
    const listed = scanStore
      .put(scan)
      .then(() => scanStore.list())
      .then(
        (infos): ListUpdate => ({ recent: infos.length > 0 ? infos : undefined }),
        () => undefined,
      );
    return new Promise((resolve) => {
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        resolve(undefined);
      }, SAVE_WAIT_MS);
      void listed.then((update) => {
        const current = request === listCount.current;
        if (!timedOut) {
          clearTimeout(timer);
          resolve(current ? update : undefined);
        } else if (current && update) {
          setRecent(update.recent);
        }
      });
    });
  };

  /**
   * Shows a prepared score; every state change happens in this one synchronous batch. `keep`
   * selects the given part and voice again (after a lyric save) where the new score has them.
   */
  const show = (
    { written, unrolled }: Prepared,
    {
      scanned: fromScan,
      file,
      entry,
      reused = false,
      update,
      keep,
      savedState,
      opened,
    }: {
      scanned: boolean;
      file: File;
      entry?: ScanEntry;
      opened?: OpenedFile;
      reused?: boolean;
      update?: ListUpdate;
      keep?: Keep;
      savedState?: SavedState;
    },
  ) => {
    setScore(written);
    setPerformed(unrolled);
    setScanned(fromScan);
    setCurrentFile(fromScan || opened ? file : undefined);
    setScanEntry(fromScan ? entry : undefined);
    setOpenedFile(fromScan ? undefined : opened);
    setReusedNotice(reused);
    setSaved(savedState);
    setEditing(undefined);
    if (update) setRecent(update.recent);
    onClear?.();
    const targetBytes = fromScan ? entry?.bytes : opened?.bytes;
    if (targetBytes) {
      onEditTarget?.({
        bytes: new Uint8Array(targetBytes),
        save: (bytes) => laneSave.current(bytes),
      });
    }
    setError(undefined);
    setPartId(undefined);
    setVoice(undefined);
    const kept = keep?.partId && written.parts.find((p) => p.id === keep.partId);
    if (kept && kept.notes.length > 0) {
      setPartId(kept.id);
      const keptVoice = partVoices(kept).some((v) => v.voice === keep.voice)
        ? keep.voice
        : undefined;
      selectVoice(unrolled, kept.id, keptVoice);
      return;
    }
    const withNotes = written.parts.filter((p) => p.notes.length > 0);
    if (withNotes.length === 1) select(unrolled, withNotes[0].id);
  };

  /**
   * Loads a scan result, saves it (save before show), then shows it; `load` is the loadCount
   * value of the request that produced it. A result that fails to parse is never saved.
   */
  const openScanned = async (
    file: File,
    load: number,
    entry: Omit<SavedScan, 'savedAt'>,
    reused: boolean,
  ) => {
    let prepared: Prepared;
    try {
      prepared = await prepare(file);
    } catch (e) {
      if (load === loadCount.current) setError(`${errorMessage(e)} ${FALLBACK_HINT}`);
      return;
    }
    if (load !== loadCount.current) return;
    const update = await saveAndList(stamped(entry));
    if (load !== loadCount.current) {
      // A newer request took over; the store did change, so keep the list true to it.
      if (update) setRecent(update.recent);
      return;
    }
    show(prepared, { scanned: true, file, entry, reused, update });
  };

  /** Loads a saved scan like a fresh one, and marks it as just used. */
  const loadSaved = (saved: SavedScan, load: number, reused: boolean) =>
    openScanned(scanResultFile(saved.bytes, saved.name), load, saved, reused);

  /**
   * Saves `entry` in place of the loaded scan's Recent scans entry (save before show, as a scan),
   * then shows it with the same part and voice selected. The status slot shows `state`, or the
   * alert when the save failed.
   */
  const replaceEntry = async (entry: ScanEntry, state: Exclude<SavedState, 'failed'>) => {
    const load = ++loadCount.current;
    const file = scanResultFile(entry.bytes, entry.name);
    const keep = { partId, voice };
    let prepared: Prepared;
    try {
      prepared = await prepare(file);
    } catch (e) {
      if (load === loadCount.current) setError(errorMessage(e));
      return;
    }
    if (load !== loadCount.current) return;
    const update = await saveAndList(stamped(entry));
    if (load !== loadCount.current) {
      if (update) setRecent(update.recent);
      return;
    }
    show(prepared, {
      scanned: true,
      file,
      entry,
      reused: reusedNotice,
      update,
      keep,
      savedState: update ? state : 'failed',
    });
  };

  /** Saves an edited scan; the first scan's bytes stay in `original` over later edits. */
  const saveEdited = (bytes: Uint8Array, kind: EditorKind) => {
    if (!scanEntry) return;
    const { id, name, original = scanEntry.bytes } = scanEntry;
    void replaceEntry({ id, name, bytes: bytes.slice().buffer, original }, kind);
  };

  /**
   * Applies edited bytes to the opened file (VC-048): like `replaceEntry` without the store. The
   * edited file keeps the opened name, and shows with the same part and voice selected.
   */
  const applyToFile = async (bytes: Uint8Array) => {
    if (!openedFile) return;
    const load = ++loadCount.current;
    const opened = { name: openedFile.name, bytes: bytes.slice().buffer };
    const file = new File([opened.bytes], opened.name);
    const keep = { partId, voice };
    let prepared: Prepared;
    try {
      prepared = await prepare(file);
    } catch (e) {
      if (load === loadCount.current) setError(errorMessage(e));
      return;
    }
    if (load !== loadCount.current) return;
    show(prepared, { scanned: false, file, opened, keep, savedState: 'applied' });
  };

  /** Puts the scan back as it was scanned: the entry is unedited again (no `original`). */
  const revertToScan = () => {
    if (!scanEntry?.original) return;
    const { id, name, original } = scanEntry;
    void replaceEntry({ id, name, bytes: original }, 'reverted');
  };

  /** Closes the dialog and returns focus to the button that opened it. */
  const closeEditor = () => {
    const opener =
      editing === 'details'
        ? detailsButton
        : editing === 'notes'
          ? notesButton
          : editing === 'revert'
            ? revertButton
            : editButton;
    setEditing(undefined);
    opener.current?.focus();
  };

  const saveEditor = (bytes: Uint8Array) => {
    const kind = editing === 'details' || editing === 'notes' ? editing : 'lyrics';
    closeEditor();
    if (scanEntry) saveEdited(bytes, kind);
    else void applyToFile(bytes);
  };

  useEffect(() => {
    laneSave.current = (bytes: Uint8Array) => {
      if (scanEntry) saveEdited(bytes, 'notes');
      else void applyToFile(bytes);
    };
  });

  /** "Discard edits": focus moves to "Edit details", since "Revert to scan" turns disabled. */
  const confirmRevert = () => {
    setEditing(undefined);
    detailsButton.current?.focus();
    revertToScan();
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const load = ++loadCount.current;
    setSaved(undefined);
    try {
      const bytes = await file.arrayBuffer();
      const prepared = await prepare(file);
      if (load === loadCount.current) {
        show(prepared, { scanned: false, file, opened: { name: file.name, bytes } });
      }
    } catch (e) {
      if (load === loadCount.current) setError(errorMessage(e));
    }
  };

  const handleScan = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !omrUrl) return;
    const load = ++loadCount.current;
    const controller = new AbortController();
    scanAbort.current = controller;
    setScanning(true);
    // The status slot shows one thing at a time: a new scan replaces an old error.
    setError(undefined);
    setSaved(undefined);
    const stem = stripExtension(file.name);
    // Without a store, nothing is awaited before the request (as before VC-020).
    let hash: string | undefined;
    if (scanStore) {
      hash = await hashFile(file);
      if (load !== loadCount.current) return;
      const saved = hash ? await scanStore.get(hash).catch(() => undefined) : undefined;
      if (load !== loadCount.current) return;
      if (saved) {
        setScanning(false);
        await loadSaved(saved, load, true);
        return;
      }
    }
    let bytes: ArrayBuffer;
    try {
      const result = await scanSheetMusic(file, omrUrl, controller.signal);
      bytes = await result.arrayBuffer();
    } catch (e) {
      if (load !== loadCount.current || isAbort(e)) return;
      setScanning(false);
      setError(`${scanErrorMessage(e)} ${FALLBACK_HINT}`);
      return;
    }
    if (load !== loadCount.current) return;
    setScanning(false);
    await openScanned(
      scanResultFile(bytes, stem),
      load,
      { id: hash ?? randomId(), name: stem, bytes },
      false,
    );
  };

  const openSaved = async (id: string) => {
    if (!scanStore) return;
    const load = ++loadCount.current;
    setSaved(undefined);
    const entry = await scanStore.get(id).catch(() => undefined);
    if (load !== loadCount.current) return;
    if (entry) await loadSaved(entry, load, false);
    else refreshRecent();
  };

  const removeSaved = (id: string) => {
    if (!scanStore) return;
    setRecent((infos) => {
      const rest = infos?.filter((info) => info.id !== id);
      return rest && rest.length > 0 ? rest : undefined;
    });
    scanStore.remove(id).then(refreshRecent, refreshRecent);
  };

  const cancelScan = () => {
    // Bumping the count makes the cancelled request's result (or error) be ignored.
    loadCount.current++;
    scanAbort.current?.abort();
    scanAbort.current = undefined;
    setScanning(false);
  };

  const selectedPart = score?.parts.find((p) => p.id === partId);
  const voices = selectedPart ? partVoices(selectedPart) : [];
  /** The bytes the editors edit: the scan's entry, or the opened file. */
  const editBytes = scanEntry?.bytes ?? openedFile?.bytes;
  const editTitle = score?.title ?? scanEntry?.name ?? stripExtension(openedFile?.name ?? '');

  return (
    <section className="score-picker">
      {!score && (
        <div className="hero">
          <h2>What are you singing today?</h2>
          <p>Open a MusicXML score or scan a page of sheet music, then choose the part you sing.</p>
        </div>
      )}
      <div className={score ? 'open-cards open-cards--compact' : 'open-cards'}>
        <div className="open-card">
          <label className="open-card__label">
            <ScoreIcon />
            <span className="open-card__title">Open score</span>{' '}
            <input
              type="file"
              className="visually-hidden"
              accept=".musicxml,.xml,.mxl"
              aria-describedby={openDescId}
              disabled={scanning}
              onChange={(e) => void handleFile(e)}
            />
          </label>
          <p id={openDescId} className="open-card__desc">
            A MusicXML file (.musicxml, .xml or .mxl).
          </p>
        </div>
        <div className="open-card">
          <label className="open-card__label">
            <ScanIcon />
            <span className="open-card__title">Scan sheet music</span>{' '}
            <input
              type="file"
              className="visually-hidden"
              accept=".pdf,.png,.jpg,.jpeg"
              aria-describedby={scanDescId}
              disabled={!omrUrl || scanning}
              onChange={(e) => void handleScan(e)}
            />
          </label>
          <p id={scanDescId} className="open-card__desc">
            A PDF or photo of printed music, read for you.
          </p>
        </div>
      </div>
      {!omrUrl && <p className="muted small">{NO_SERVICE_NOTE}</p>}
      {/* Always rendered with a fixed height, so activity and errors never move the page. It has
          no role: the banner and the alert inside keep theirs. */}
      <div className="score-picker__status">
        {scanning ? (
          <div className="banner banner--info">
            <p className="banner__row">
              <span role="status">Scanning… this can take a minute.</span>{' '}
              <button type="button" className="btn btn--secondary" onClick={cancelScan}>
                Cancel
              </button>
            </p>
            <div className="indeterminate" aria-hidden="true" />
          </div>
        ) : error ? (
          <p role="alert" className="alert score-picker__alert">
            {error}
          </p>
        ) : saved === 'failed' ? (
          <p role="alert" className="alert score-picker__alert">
            {NOT_SAVED_NOTE}
          </p>
        ) : (
          saved !== undefined && (
            <p role="status" className="banner banner--info">
              {saved === 'details'
                ? DETAILS_SAVED_NOTE
                : saved === 'notes'
                  ? NOTES_SAVED_NOTE
                  : saved === 'reverted'
                    ? REVERTED_NOTE
                    : saved === 'applied'
                      ? APPLIED_NOTE
                      : SAVED_NOTE}
            </p>
          )
        )}
      </div>
      {recent && (
        <section aria-labelledby={recentHeadingId}>
          <h3 id={recentHeadingId}>Recent scans</h3>
          <ul className="recent-grid">
            {recent.map((info) => (
              <li key={info.id} className="card recent-card">
                <span className="recent-card__name">{info.name}</span>{' '}
                <time className="muted small" dateTime={new Date(info.savedAt).toISOString()}>
                  {new Date(info.savedAt).toLocaleString()}
                </time>{' '}
                <span className="recent-card__actions">
                  <button
                    type="button"
                    className="btn btn--secondary"
                    aria-label={`Open ${info.name}`}
                    disabled={scanning}
                    onClick={() => void openSaved(info.id)}
                  >
                    Open
                  </button>{' '}
                  <button
                    type="button"
                    className="btn"
                    aria-label={`Remove ${info.name}`}
                    disabled={scanning}
                    onClick={() => removeSaved(info.id)}
                  >
                    Remove
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {score && reusedNotice && <p className="banner banner--warning">{REUSED_NOTICE}</p>}
      {score && scanned && <p className="banner banner--warning">{SCANNED_NOTICE}</p>}
      {score && currentFile && (
        <p className="score-picker__file-actions">
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => downloadFile(currentFile, currentFile.name)}
          >
            {scanned ? 'Download .mxl' : 'Download score'}
          </button>{' '}
          {editBytes && (
            <button
              ref={editButton}
              type="button"
              className="btn btn--secondary"
              onClick={() => setEditing('lyrics')}
            >
              Edit lyrics
            </button>
          )}{' '}
          {editBytes && (
            <button
              ref={detailsButton}
              type="button"
              className="btn btn--secondary"
              onClick={() => setEditing('details')}
            >
              Edit details
            </button>
          )}{' '}
          {editBytes && (
            <button
              ref={notesButton}
              type="button"
              className="btn btn--secondary"
              onClick={() => setEditing('notes')}
            >
              Edit notes
            </button>
          )}{' '}
          {/* Always shown with the editors and only disabled, so the row never changes (VC-045). */}
          {scanEntry && (
            <button
              ref={revertButton}
              type="button"
              className="btn btn--secondary"
              disabled={!scanEntry.original}
              onClick={() => setEditing('revert')}
            >
              Revert to scan
            </button>
          )}
        </p>
      )}
      {score && (
        <>
          <h2 className="score-title">{score.title}</h2>
          <fieldset className="part-grid">
            <legend>Parts</legend>
            {score.parts.map((part) => (
              <label key={part.id} className="part-card">
                <input
                  type="radio"
                  name={radioName}
                  value={part.id}
                  checked={part.id === partId}
                  disabled={part.notes.length === 0}
                  onChange={() => select(performed ?? score, part.id)}
                />
                {partLabel(part)}
              </label>
            ))}
          </fieldset>
          {selectedPart && voices.length > 1 && (
            <fieldset className="voice-pills">
              <legend>Voices</legend>
              <label>
                <input
                  type="radio"
                  name={voiceRadioName}
                  value=""
                  checked={voice === undefined}
                  onChange={() => selectVoice(performed ?? score, selectedPart.id, undefined)}
                />
                All voices
              </label>
              {voices.map((info) => (
                <label key={info.voice}>
                  <input
                    type="radio"
                    name={voiceRadioName}
                    value={info.voice}
                    checked={voice === info.voice}
                    onChange={() => selectVoice(performed ?? score, selectedPart.id, info.voice)}
                  />
                  {voiceLabel(info)}
                </label>
              ))}
            </fieldset>
          )}
          {selectedPart ? (
            <p className="muted">
              Selected part: {selectedPart.name}
              {voice !== undefined && `, voice ${voice}`}
            </p>
          ) : (
            <p className="muted">Pick your part</p>
          )}
        </>
      )}
      {score && editing === 'details' && editBytes && (
        <ScoreDetailsEditor
          title={editTitle}
          bytes={new Uint8Array(editBytes)}
          onSave={saveEditor}
          onClose={closeEditor}
        />
      )}
      {score && editing === 'notes' && editBytes && (
        <PitchEditor
          title={editTitle}
          bytes={new Uint8Array(editBytes)}
          onSave={saveEditor}
          onClose={closeEditor}
        />
      )}
      {score && editing === 'revert' && scanEntry?.original && (
        <RevertScanDialog onConfirm={confirmRevert} onCancel={closeEditor} />
      )}
      {score && editing === 'lyrics' && editBytes && (
        <LyricEditor
          title={editTitle}
          bytes={new Uint8Array(editBytes)}
          partId={partId}
          voice={voice}
          onSave={saveEditor}
          onClose={closeEditor}
        />
      )}
    </section>
  );
}
