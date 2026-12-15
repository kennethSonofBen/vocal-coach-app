// Stand-in for Audiveris in the service tests.
// Usage: node fake-converter.mjs <mode> <outDir> <inFile> [extra...]
//   mxl:           writes the fixture .mxl under <outDir>/book/ and exits 0
//   empty:         writes nothing and exits 0
//   fail:          exits 1
//   sleep:         waits 30 s (longer than any test timeout), then exits 0
//   args:          writes <outDir>/args.musicxml with JSON {argv, input (base64 of <inFile>)}, exits 0
//   multi:         writes several outputs (b/z.mxl, a/y.mxl, a/0.xml, 0.musicxml), exits 0
//   xmlonly:       writes b/2.musicxml and a/1.xml (no .mxl), exits 0
//   mxl-fail:      writes the fixture .mxl, then exits 1
//   partial-sleep: writes a file under <outDir>, writes its pid to [extra[0]] if given, sleeps 30 s
//   omr:           like Audiveris: writes <outDir>/input.mxl (two parts "A." / "B.") and
//                  <outDir>/input.omr (book.xml, sheet#1/sheet#1.xml, sheet#1/BINARY.png), exits 0
//   omr-bad:       writes the same input.mxl next to a garbage input.omr, exits 0
//   omr-xml:       writes <outDir>/input.musicxml (plain text, no .mxl) and the input.omr, exits 0
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { zipOf } from './zip.mjs';

const [mode, outDir, inFile, ...extra] = process.argv.slice(2);
const fixture = new URL('./fixtures/two-parts.mxl', import.meta.url);
const omrFixture = (name) => readFile(new URL(`./fixtures/omr/${name}`, import.meta.url));
const container =
  '<?xml version="1.0" encoding="UTF-8"?><container><rootfiles>' +
  '<rootfile full-path="input.xml" media-type="application/vnd.recordare.musicxml+xml"/>' +
  '</rootfiles></container>';
const writeOmrMxl = async () =>
  writeFile(
    join(outDir, 'input.mxl'),
    zipOf({
      'META-INF/container.xml': container,
      'input.xml': await omrFixture('satb-two-staves.musicxml'),
    }),
  );
const writeOmr = async () =>
  writeFile(
    join(outDir, 'input.omr'),
    zipOf({
      'book.xml': await omrFixture('book.xml'),
      'sheet#1/sheet#1.xml': await omrFixture('sheet-1.xml'),
      'sheet#1/BINARY.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]),
    }),
  );
const sleep = () => new Promise((resolve) => setTimeout(resolve, 30_000));

if (mode === 'mxl') {
  await mkdir(join(outDir, 'book'), { recursive: true });
  await copyFile(fixture, join(outDir, 'book', 'score.mxl'));
} else if (mode === 'fail') {
  process.exit(1);
} else if (mode === 'sleep') {
  await sleep();
} else if (mode === 'args') {
  const input = (await readFile(inFile)).toString('base64');
  await writeFile(
    join(outDir, 'args.musicxml'),
    JSON.stringify({ argv: process.argv.slice(2), input }),
  );
} else if (mode === 'multi') {
  await mkdir(join(outDir, 'a'), { recursive: true });
  await mkdir(join(outDir, 'b'), { recursive: true });
  await writeFile(join(outDir, 'b', 'z.mxl'), 'B-MXL');
  await writeFile(join(outDir, 'a', 'y.mxl'), 'A-MXL');
  await writeFile(join(outDir, 'a', '0.xml'), 'A-XML');
  await writeFile(join(outDir, '0.musicxml'), 'ROOT-MUSICXML');
} else if (mode === 'xmlonly') {
  await mkdir(join(outDir, 'a'), { recursive: true });
  await mkdir(join(outDir, 'b'), { recursive: true });
  await writeFile(join(outDir, 'b', '2.musicxml'), 'B-MUSICXML');
  await writeFile(join(outDir, 'a', '1.xml'), 'A-XML');
} else if (mode === 'mxl-fail') {
  await copyFile(fixture, join(outDir, 'score.mxl'));
  process.exit(1);
} else if (mode === 'partial-sleep') {
  await writeFile(join(outDir, 'partial.mxl'), 'half-written');
  if (extra[0]) await writeFile(extra[0], String(process.pid));
  await sleep();
} else if (mode === 'omr') {
  await writeOmrMxl();
  await writeOmr();
} else if (mode === 'omr-bad') {
  await writeOmrMxl();
  await writeFile(join(outDir, 'input.omr'), 'PK\u0003\u0004 not really a zip');
} else if (mode === 'omr-xml') {
  await copyFile(
    new URL('./fixtures/omr/satb-two-staves.musicxml', import.meta.url),
    join(outDir, 'input.musicxml'),
  );
  await writeOmr();
} else if (mode !== 'empty') {
  console.error(`unknown mode: ${mode}`);
  process.exit(2);
}
