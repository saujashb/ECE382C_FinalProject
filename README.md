# FlowScope
### Automated Control Flow Graph & Test Coverage Analyzer

An interactive, local web application for **ECE 382C Software Testing** by **Shentong Zhong and Saujash Barman**. Paste Java source code and automatically generate a **statement-level control-flow graph (CFG)**, enumerate structural coverage requirements, score test execution traces, and generate short graph-valid paths that tour requirements.

![FlowScope application screenshot](preview.png)

## Requirements

- **JDK 17 or newer** (including `javac`, not just the Java runtime).
- A modern browser (Chrome, Safari, Firefox, or Edge).
- No Maven, npm, pip, Python, cloud account, or external Java dependencies.

## Launch

**macOS / Linux**

```bash
git clone https://github.com/saujashb/ECE382C_FinalProject.git
cd ECE382C_FinalProject
./scripts/run.sh
```

If you downloaded the GitHub ZIP rather than cloning, extract it, open a terminal inside its extracted top-level directory, and run `./scripts/run.sh`.

**Windows Command Prompt**

```bat
git clone https://github.com/saujashb/ECE382C_FinalProject.git
cd ECE382C_FinalProject
scripts\run.bat
```

Open **http://localhost:8080** in your browser. Stop the server using Ctrl+C.

A custom port can be specified as `./scripts/run.sh 9090` (macOS/Linux) or `scripts\run.bat 9090` (Windows).

For a quick sanity check:

```bash
./scripts/test.sh
```

The main launch script recompiles `src/*.java` into `build/`, then launches a server listening on **127.0.0.1** only.

## Quick demo

1. On launch, the sample Java source is preloaded and analyzed automatically.
2. Select either `Example.categorize(int)` or `Example.countdown(int)` in the sidebar.
3. Open **Flow graph** to inspect each entry/exit, branch, action, and labeled transition. Straight-line statements are grouped visually by default. Click a block for its original node IDs and source lines, then use **Expand block** to inspect individual nodes. Turn off **Group straight-line statements** to show every statement separately.
4. Open **Requirements** to view node, edge, edge-pair, and prime-path requirements. Filter by coverage type. Click a requirement path to highlight a suggested complete walk on the graph.
5. Click **Simulate** to add that *hypothetical* walk as an example path. It contributes to the trace-coverage calculation, but **does not constitute evidence that a real test executed it**.
6. Open **Test coverage** to enter actual recorded node traces (e.g. `N13 N9 N10 N0` on the included `categorize` sample), with spaces, commas or arrow characters between IDs. Only ENTRY-to-EXIT walks whose consecutive node pairs are CFG edges will be accepted.
7. View coverage percentages for each criterion; export a full JSON report with the **Export report** button.
8. Use **Import report** to reopen an exported JSON report. New exports include the analyzed Java source and the selected method's traces. Older exports without source require their matching source to be analyzed first.

## Features

| Capability | Implemented |
|---|---|
| Parse Java classes and discover methods | Yes |
| Generate CFGs for `if` / `else`, `while`, `do-while`, `for`, enhanced `for`, `switch`, `return`, `throw`, `break`, `continue` | Yes |
| Handle nested control-flow constructs and normal loop back-edges | Yes |
| Node, edge, edge-pair requirements | Yes |
| Prime-path enumeration (maximal simple paths and cycles) | Yes |
| Score user-supplied observed node traces with direct subpath touring | Yes |
| Graph-valid, shortest-connector walk recommendations | Yes |
| Display coverage by criterion, highlight routes, select methods, export reports | Yes |
| Automatically run/instrument JUnit tests and collect traces | **No** (see limitations) |
| Prove path feasibility or synthesize concrete Java input values | **No** |

## Structural coverage definitions

For a CFG \(G=(V,E)\):

- **Node coverage:** Every reachable vertex must appear somewhere in at least one recorded test trace.
- **Edge coverage:** Every directed edge \((u,v)\) must appear as consecutive nodes in a trace.
- **Edge-pair coverage:** Every consecutive pair of edges \((u,v),(v,w)\) must be traversed consecutively, so the trace contains `[u, v, w]`.
- **Prime-path coverage:** Enumerate every simple path that is not a **proper contiguous subpath** of any other simple path. Simple cycles may repeat only their starting vertex at the end. A trace satisfies a prime path if it contains the entire prime-path node sequence contiguously (**direct touring**).

The analyzer explores simple paths by bounded DFS, retaining only completed simple cycles and open paths that cannot extend at either end. A reverse adjacency map checks backward extension; forward extension is checked during traversal. This avoids storing every simple-path prefix and eliminates pairwise subpath filtering. Cycle rotations remain separate requirements, and final prime paths use the original descending-length/node-sequence order so requirement IDs remain stable. The 6,000-path limit counts every explored simple path and cycle, including discarded prefixes. It derives a recommended complete walk for each requirement by concatenating:

`shortest(ENTRY, first_requirement_node) + requirement + shortest(last_requirement_node, EXIT)`

Duplicate connector junction vertices are removed. Paths are validated on CFG edges. **These are structural walks, not guaranteed feasible Java executions**: different branches may impose contradictory conditions.

## Data model

The `POST /api/analyze` endpoint accepts the Java source as `text/plain; charset=UTF-8` and returns JSON:

```json
{
  "methods": [{
    "id": "m0",
    "name": "Example.categorize(int)",
    "entry": "N13",
    "exit": "N0",
    "nodes": [{"id": "N13", "label": "ENTRY", "type": "entry", "line": 2}],
    "edges": [{"from": "N13", "to": "N9", "label": ""}],
    "requirements": [{"id": "node_N13", "type": "node", "path": ["N13"]}],
    "suggestions": {"node_N13": ["N13", "N9", "N10", "N0"]},
    "warnings": []
  }]
}
```

The JSON snippet above is **illustrative and abridged**, not a complete API response. Only source code is sent from the UI to the local server; analysis is entirely local. The server **never executes the submitted code**.

## Implementation

```text
ECE382C_FinalProject/
  README.md
  src/
    Analyzer.java          Java AST to CFG construction
    Graph.java             Node/edge graph representation
    PathAnalysis.java      Structural requirements and paths
    Json.java              Minimal JSON serializer
    Server.java            Local HTTP server and REST endpoint
    SelfTest.java          Algorithm regression suite
    PrimePathComparison.java  Original enumerator, comparisons, benchmark
  web/
    index.html             Dashboard markup
    styles.css             Responsive app styles
    app.js                 SVG rendering, coverage, filters, and forms
    coverage.js            Per-trace coverage cache and reference counts
    coverage-tests.html    Differential coverage and UI checks
    report.js              Report parsing, graph signatures, trace validation
    report-tests.html      Import round-trip and failure checks
    graph-view.js          Display grouping and cached routed layouts
    graph-view-tests.html  Browser geometry and interaction checks
    vendor/elkjs/          Local layout engine, license, package provenance
  examples/Example.java
  scripts/run.sh
  scripts/run.bat
  scripts/test.sh
```

The original proposal mentioned **JavaParser** and a library such as **JGraphT**. This implementation uses the **JDK Compiler Tree API** (`com.sun.source.tree`, `JavacTask`) as an equivalent, real Java syntax parser. Parsing, CFG construction, and coverage algorithms use only the JDK. The browser bundles ELK.js 0.12.2 locally for layered node placement and orthogonal edge routing. No package installation, CDN, or network service is needed at runtime. Its license and source/package details are in `web/vendor/elkjs/LICENSE.md` and `web/vendor/elkjs/NOTICE.txt`.

Graph layout separates forward flow from DFS feedback edges so loop bodies stay below their headers and loop returns use side attachment points. Distinct edge ports and spacing reduce overlapping routes; labels have reserved space and white backgrounds. Node dimensions follow the visible text without reducing font sizes; compact spacing and smaller ENTRY/EXIT boxes reduce unused graph area. Layout results are cached across zoom, trace highlighting, and tab changes. Complex graphs may still contain edge crossings.

Statement grouping is a display projection only: the original nodes, edges, requirement IDs, traces, coverage percentages, and JSON exports remain statement-level. Groups follow single-successor/single-predecessor chains of ordinary actions, leaving decisions, loop headers, jumps, ENTRY, and EXIT separate. Group details expose every original statement; highlights distinguish selected statements within a group.

Coverage is maintained incrementally per method. Adding a trace computes its covered requirement IDs once; reference counts track how many traces cover each requirement. Removing a trace updates only its cached IDs, so requirements remain covered while another trace still covers them. Summary views and exports reuse cached totals. Clearing traces releases their cached sets, and successful fresh analysis resets all method caches. Trace records and node sequences are immutable, while exported traces retain their existing `name`, `path`, and `origin` fields. The cache uses additional memory proportional to the covered requirement IDs retained per trace.

Reports exported by this version include `schemaVersion: 2` and the Java source used for the displayed analysis. Unanalyzed editor changes are not substituted for that source. Import runs fresh local analysis, checks the report graph against the selected method, validates every ENTRY-to-EXIT trace, and recomputes coverage rather than trusting saved summaries or requirement flags. Trace names and observed/simulated origins are preserved. Imports for the same source merge traces without duplicate name/path pairs and retain other methods' traces; a different-source report replaces the workspace only after all validation succeeds. Older reports without source can be imported when their matching source is already analyzed. Invalid files or failed analysis leave the current workspace intact. Import accepts JSON files up to 25 MB.

## Scope and important limitations

- The graph is **statement-level**, not expression-level. Short-circuit `&&`/`||`, ternary expressions, evaluation order inside statements, implicit runtime exceptions, polymorphic dispatch, and interprocedural effects are not expanded into separate CFG nodes. This is displayed as a modeling warning in the UI.
- For accuracy, unsupported control-flow constructs such as `try`/`catch`/`finally`, labeled breaks/continues, and `assert` produce an explicit analysis error rather than silently drawing inaccurate edges.
- Direct `throw` statements connect to the method exit and carry an exception-flow warning.
- Traces are **entered manually**. This app does not instrument or run Java test suites, and it does not automatically map input values to executed branches. To evaluate actual test executions, a user must obtain their node sequences with instrumentation outside the app. **The Simulate control only adds hypothetical graph walks**.
- Prime-path requirements can be structurally impossible to tour in a particular real execution. Suggested walks are BFS-minimal connections in the graph, not SAT/SMT-solved feasible tests.
- Requirements are capped at **240 CFG nodes**, **6,000 enumerated simple paths**, **2,000 prime paths**, **7,000 requirements**, and **100 KB Java source** per request; excessive requests fail with a clear message instead of returning truncated results.
- The app parses one pasted Java source file at a time, with all methods (including methods in nested classes) returned in a selectable list. It does not perform type checking, compile uploaded classes, or resolve external classpaths.
- Branch edges with identical endpoints are merged. The trace model distinguishes transitions by consecutive node IDs, not by separately labeled parallel edges.
- Test records are **in-memory in the browser tab** and clear on fresh analysis or page reload. Export a report to keep a durable snapshot.

## Verification

The built-in regression suite tests if/else, for with break and continue, do/while, switch, multiple methods, parse errors, unsupported control flow, and all four coverage types. It also verifies that every offered suggestion is an ENTRY-to-EXIT walk that contains its claimed coverage requirement. It compares the new prime-path enumerator against the original enumerate-all/filter algorithm on every directed graph with up to four vertices (including self-loops and disconnected graphs), 1,000 larger seeded graphs, and Java control-flow examples. Successful results must match exactly, including ordering. Additional checks cover cycle rotations, backward extension, and the exploration/prime-path limits.

```bash
javac -encoding UTF-8 -d build src/*.java
java -ea -cp build SelfTest
```

Run the optional enumeration benchmark from the project root after compilation:

```bash
java -Xms256m -Xmx256m -cp build PrimePathComparison
```

A local Java 27 run produced the following results. Each case receives 30 warm-up calls per algorithm; measurements alternate algorithm order and report the median of nine batches. These are standalone microbenchmark measurements, not end-to-end application latency or JMH results; timings depend on the machine, JVM, JIT compilation, and garbage collection.

| Graph | Original ms | New ms | Speedup | Original stored paths | New stored paths |
|---|---:|---:|---:|---:|---:|
| `Example.categorize(int)` | 0.2861 | 0.0231 | 12.39x | 120 | 17 |
| `Example.countdown(int)` | 0.2068 | 0.0177 | 11.72x | 113 | 16 |
| Linear chain, 100 nodes | 16.0973 | 0.2252 | 71.49x | 5,050 | 1 |
| Six sequential diamonds | 2.9189 | 0.0626 | 46.64x | 967 | 64 |
| Eight sequential diamonds | 39.7671 | 0.2866 | 138.73x | 4,025 | 256 |
| Cycle, 20 nodes | 0.5837 | 0.0538 | 10.86x | 420 | 20 |
| Complete directed graph, 5 nodes, with self-loops | 4.9763 | 0.2287 | 21.75x | 650 | 325 |

Stored-path counts measure retained completed node sequences, not peak heap usage. Both algorithms also retain DFS working state. Enumeration remains exponential in the worst case, and the original limits remain in place. The original implementation is retained in `PrimePathComparison` for validation and benchmarking only; production analysis uses the new enumerator.

Open **http://localhost:8080/graph-view-tests.html** while the server is running to run browser regression checks. These verify that routed edge segments avoid nodes, edge segments do not overlap in the fixtures, labels stay clear of nodes, forward flow remains downward, grouping preserves the original graph and coverage, and expansion/collapse, partial highlighting, cached zoom, fit, rapid method switching, and mobile controls work. Fixtures include branches, nested loops, switches, early returns, self-loops, and methods without reachable exits.

Open **http://localhost:8080/coverage-tests.html** to run incremental coverage checks. They compare cached results with independent full recalculation after additions, overlapping removals, repeated clearing, and seeded mixed operations. They also verify method isolation, invalid/duplicate rejection, immutable traces, export compatibility, fresh-analysis resets, and that summary reads/removals do not repeat subpath matching.

Open **http://localhost:8080/report-tests.html** to run report-import checks for source-inclusive/legacy round trips, duplicate merging, method isolation, file input and mobile controls, recomputed coverage, preserved origins, malformed files, graph mismatches, invalid traces, size limits, and network failures. These checks verify that failed imports preserve the existing workspace.

UI interaction checks were also performed in a Chromium browser for requirements, hypothetical trace addition, graph highlighting, and coverage percentages.

## Collaboration

Built as an editable starter implementation for the proposed project **Automated Control Flow Graph and Test Coverage Analyzer**. The GitHub Actions workflow runs the Java regression suite on each push and pull request.
