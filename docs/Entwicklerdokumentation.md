# CadLite – Entwicklerdokumentation

## Überblick
CadLite ist eine Electron-App. Der CAD-Kern läuft als WebAssembly (OpenCascade über replicad) im Renderer-Prozess, die Oberfläche nutzt Three.js. Es gibt keinen Server.

```
main.js        Electron-Hauptprozess: Fenster, Dateidialoge, Updates (electron-updater / GitHub-API)
preload.js     sichere Brücke (cadAPI): WASM lesen, Datei speichern/öffnen, Update, Version
src/engine.js  Feature-Modell, Rebuild, Constraints, Meshing, STL
src/slicer.js  Slicer: Schichten, Wände, Haut, Füllung, Stützen, G-Code, Ausrichtungsanalyse
src/ui.js      Oberfläche: Viewport, Skizzen, Auswahl, Eigenschaften, Slicer-Panel
src/threemf.js 3MF-Schreiber (eigener ZIP-Writer)
src/index.html, style.css
build.mjs      esbuild-Bündelung nach dist/ und Kopie der WASM-Datei
test/          Engine- und Slicer-Tests (Node, ohne Oberfläche)
.github/       Workflows: Tests, Release
```

## Bauen und Testen
```bash
npm install
npm start                 # baut dist/ und startet Electron (--no-sandbox)
npm test                  # test/engine.test.mjs
npm run test:slicer       # test/slicer.test.mjs
npm run dist              # Pakete für das aktuelle System (release/)
```
- `build.mjs` bündelt `src/ui.js` mit esbuild zu `dist/renderer.js` (ESM, `<script type="module">`), kopiert HTML, CSS, Icon und `replicad_single.wasm`.
- Die Content-Security-Policy enthält `'unsafe-eval'` (Ausdrücke werden mit `new Function` ausgewertet) und `'wasm-unsafe-eval'`.
- Die Tests geben Ergebnisse aus und prüfen sie nicht per Assertion; einige Fehlermeldungen sind absichtlich (z. B. Verrundung mit zu großem Radius).

## Datenmodell (`.cadlite`)
Ein Projekt ist ein JSON-Dokument:
```jsonc
{
  "params":   [{ "name": "breite", "value": 40 }],
  "bed":      { "x": 220, "y": 220, "z": 250 },
  "features": [ { "id": "…", "type": "box", "op": "join", … } ],
  "rb":       3,            // optional: Zeitleisten-Marke (Index des letzten aktiven Features)
  "slicer":   { "layer": 0.2, "startGcode": "…" }   // optional: Slicer-Einstellungen
}
```
Zahlenfelder sind Zahlen oder Ausdrücke (Strings), ausgewertet mit den Parametern und den Formmaßen (`R1_w`, `K1_r` …).

### Feature-Typen
`box, cylinder, sphere, cone, sketch (Extrusion/Rotation), fillet, chamfer, shell, hole, presspull, loft, sweep, thread, mirror, linpattern, circpattern, move, scale, place, combine, select`.

Gemeinsame Felder: `id`, `type`, `name`, `suppressed`, bei Grundkörpern und Skizzen `op` (`join | cut | intersect | new`). Neue Typen: Eintrag in `DEFAULTS` und `applyFeature` (engine.js) und in `SCHEMA` (ui.js) plus Toolbar-Knopf in `index.html`.

## Engine (`src/engine.js`)
- `rebuild(doc, upTo, captureBefore)` baut das Modell vollständig neu (entprellt in der Oberfläche) und liefert `{ shape, errors, status, params, base, bodyNo, bodies, count }`. `upTo` begrenzt den Bau (Rollback); `captureBefore` liefert eine Kopie des Körpers vor einem Feature (Geisterkörper beim Auswählen).
- Mehrere Körper: aktiver Körper `cur` plus `stash`. `op: "new"` legt den aktiven Körper ab; `combine` und `select` arbeiten mit Körpernummern. Das Ergebnis ist bei mehreren Körpern ein Compound.
- replicad-Operationen verbrauchen ihre Eingaben: vor Wiederverwendung `.clone()`.
- **Topologie-Referenzen:** Kanten und Flächen werden geometrisch beschrieben (`edgeDesc`, `faceDesc`: Mittelpunkt, Länge, Normale) und mit `matchEdges`/`matchFaces` gierig wiedergefunden (Toleranz max(0,5 mm, 12 % der Bounding-Box-Diagonale)). So überleben Auswahlen Parameteränderungen.
- **Constraints:** `solvePoly` löst Linienzüge mit Newton-Verfahren (Minimum-Norm-Schritt, numerische Jacobi-Matrix, Rang → Freiheitsgrade). `sketchEval` liefert die ausgewerteten Formen mit Namen und Variablen.
- Meshing: `meshShape`, `meshStats`, `toBinarySTL`; 3MF in `threemf.js`; STEP über replicad.

## Weitere Module (ab 1.2)
- `src/sheet.js`: Blech-Mathematik (Querschnitt mit Bögen, Abwicklung, DXF), ohne OpenCascade.
- `src/extras.js`: Masseneigenschaften, OBJ/GLB, Interferenz, Bewegungsstudie.
- `mcp/server.mjs`: MCP-Server auf Basis der Engine (stdout gehört dem Protokoll, OpenCascade-Ausgaben gehen nach stderr).
- Neue Feature-Typen: `draft` (BRepOffsetAPI_DraftAngle), `split`, `joint` (verschiebt/dreht einen Körper), `sheet`, `import` (STEP, Base64 im Dokument; vor `rebuild` einmal `await preloadImports(doc)`).
- `doc.configs` / `doc.activeConfig`: Parameterüberschreibungen. `rebuild` liefert zusätzlich `bodyShapes`.

## Slicer (`src/slicer.js`)
`slice(mesh, opts, onProgress)` → `{ gcode, layers, preview, time, filamentMm, grams, count }`.
Pipeline: Dreiecke schneiden → Schleifen verbinden → Clipper (Even-Odd, bereinigt) → Wände (Offset) → Haut (Differenzen zu Nachbarschichten) → Füllung (Linienscharen, geschnitten mit Clipper) → Stützen (von oben nach unten, mit Abstand zum Modell) → Pfadreihenfolge (nächster Nachbar) → G-Code. `analyzeOrientations` bewertet die sechs Hauptlagen nach Überhangfläche, Kontaktfläche und Höhe. Mesh-Koordinaten in mm, Modell mittig im XY-Ursprung; der G-Code verschiebt um die halbe Bettgröße.

## Updates und Releases
Siehe [Updates-und-Releases.md](Updates-und-Releases.md). Update-Logik: `checkUpdates()` in `main.js`, IPC-Kanäle `check-updates` und `app-version`. Release-Workflow: `.github/workflows/release.yml` (Tag `v*`).

## Fehlerbehebung (Entwicklung)
- **AppImage/Electron startet nicht (Sandbox):** `--no-sandbox` ist in `main.js` und in `executableArgs` gesetzt.
- **Aushöhlen ändert nichts:** neben verrundeten Kanten gibt OpenCascade die Form unverändert zurück; die Engine meldet das per Volumenprüfung.
- **Schnitt-/Slicer-Vorschau leer:** Teil muss bei Z = 0 liegen (*Aufs Bett*).
- **Update-Prüfung schlägt fehl:** gibt es noch kein Release, meldet GitHub 404; die automatische Prüfung bleibt dann stumm, der Knopf zeigt den Fehler.
