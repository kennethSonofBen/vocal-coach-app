# Audiveris 5.11.0 .omr structure (from a real scan, reported from Kenny's machine)

-output OUT writes OUT/<input stem>.omr next to OUT/<input stem>.mxl. The service names its input input.pdf/png, so {out}/input.omr.

Zip entries: book.xml, sheet#1/ (one sheet#N/ per page), sheet#1/BINARY.png, sheet#1/sheet#1.xml (~1.7 MB).

book.xml: <book software-version="5.11.0"><sheet number="1"><page id="1"><system><part name="A." logical-id="1"/><part name="B." logical-id="2"/></system>...

sheet#1/sheet#1.xml (trimmed):
<sheet><page id="1" measure-count="17">
<system id="1" indented="true">
<stack/> (music, skip)
<part id="1" name="4580"><staff id="1" left="382" right="3069"/></part> name = id of the ONE chosen PartName sentence (lowest line)
<part id="2" name="4631"><staff id="2"/></part>
<sig><inters>
<sentence font="S-78" role="PartName" grade="0.715" staff="1" id="4578"><bounds x="244" y="913" w="53" h="52"/></sentence>
<word value="S." shape="TEXT" staff="1" id="4579"><bounds x="244" y="913" w="53" h="52"/><location x="244" y="965"/></word>
<sentence role="PartName" staff="1" id="4580"><bounds x="236" y="992" w="68" h="51"/></sentence>
<word value="A." staff="1" id="4581"><bounds .../></word>
(staff 2: sentence 4629 / word "T." y=1618; sentence 4631 / word "B." y=1698)
</inters>
<relations>
<relation source="4578" target="4579"><containment/></relation> sentence contains word
<relation source="4580" target="4581"><containment/></relation>
<relation source="4629" target="4630"><containment/></relation>
<relation source="4631" target="4632"><containment/></relation>
</relations></sig>
</system>
<system id="2"> later systems: <part id="1"> without name, staves 3, 4 ...; no PartName sentences

Links: sentences and words are siblings in <inters>; membership only via containment relations in the same system's <sig><relations>. staff attr links to <staff id>; staff ids count up through the whole sheet. Nothing marks S. and A. as two lines of one label: two PartName sentences with the same staff, stacked by bounds y. Only the chosen (lowest) line reaches MusicXML <part-name>.

Proposed fix: in system 1, for each <part>, collect PartName sentences on that part's staves, order by bounds y, join their words' values with a space -> "S. A.", "T. B."; write into MusicXML <part-name>/<part-abbreviation>, matching P1, P2... to part ids 1, 2 in order.

Measured: PDF rasterized at 300 dpi (current default) misreads the tempo crotchet as a whole note (280 BPM); 400 dpi reads crotchet = 70, keeps all notes and 116 lyrics, ~45 s vs 23 s; 350 dpi drops a note; 500/600 dpi fail "Too large image" (>20 Mpx). Option: -constant org.audiveris.omr.image.ImageLoading.pdfResolution=400. The source PDF is a third-party arrangement and must not be committed; use synthetic fixtures.
