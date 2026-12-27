# CadLite

Parametrisches 3D-CAD **mit eingebautem Slicer** für den 3D-Druck. Ablauf ähnlich Fusion 360: Skizze → Extrusion → Verrunden/Fase/Aushöhlen → Export oder direkt **Slicen zu G-Code**.

Kern: OpenCascade (über [replicad](https://replicad.xyz)), Oberfläche: Electron + Three.js. Läuft auf Linux, Windows und macOS.

## Funktionen
- Parametrische Historie mit Parametern und Ausdrücken, Zeitleisten-Rollback
- Skizzen mit Maßen und Constraints, Skizzieren auf Flächen
- Quader, Zylinder, Kugel, Kegel, Rotation, Press/Pull, Loft, Sweep (auch Feder), Gewinde
- Verrunden, Fase, Aushöhlen, Bohrung, Spiegeln, Muster
- Mehrere Körper mit Vereinigen, Abziehen, Schnittmenge, Teilen an einer Ebene
- Schräge (Formschräge), Blechteile mit Flachmuster (DXF), Konfigurationen, Einheiten in Ausdrücken
- Baugruppen: Dreh-/Schiebegelenke, Interferenzprüfung, Bewegungsstudie
- Masseneigenschaften (Volumen, Gewicht, Schwerpunkt)
- Auswahl per Klick auf Kanten und Flächen, die auch nach Änderungen erhalten bleibt
- ViewCube, Schnittansicht, Überhang-Anzeige, automatische Druckausrichtung
- Slicer mit Schichtvorschau, Stützen, Skirt/Brim, eigenem Start-/End-G-Code, Bett-Mesh, Lüfter-Schalter
- Export: STL, 3MF, STEP, OBJ, GLB, G-Code; Import: STEP; Projektdateien `.cadlite`
- MCP-Server für KI-Agenten (`docs/MCP.md`)
- Eingebaute Update-Funktion über GitHub Releases

## Installation
Die fertigen Pakete stehen unter **[Releases](https://github.com/friedlro/cadlite/releases)**.

| System | Datei | Hinweis |
|---|---|---|
| Linux (alle) | `CadLite-<Version>-x86_64.AppImage` | `chmod +x` und starten. Aktualisiert sich selbst. |
| Debian/Ubuntu/Zorin | `CadLite-<Version>-amd64.deb` | `sudo apt install ./CadLite-*.deb` |
| Windows | `CadLite-<Version>-win-x64.exe` (Installer) oder `.zip` | SmartScreen: „Weitere Informationen“ → „Trotzdem ausführen“. Installer aktualisiert sich selbst. |
| macOS | `.dmg` oder `.zip` (Intel und Apple Silicon) | Nicht signiert: Rechtsklick → „Öffnen“, oder `xattr -cr /Applications/CadLite.app`. Updates werden gemeldet und manuell installiert. |

## Dokumentation
- [Benutzerhandbuch](docs/Benutzerhandbuch.md) – alle Funktionen Schritt für Schritt
- [Slicer-Handbuch](docs/Slicer.md) – Einstellungen, G-Code, Start/Ende, Mesh, Lüfter
- [Entwicklerdokumentation](docs/Entwicklerdokumentation.md) – Aufbau, Datenformat, Tests, Bauen
- [Updates und Releases](docs/Updates-und-Releases.md) – wie Updates funktionieren und wie man eine neue Version veröffentlicht
- [Änderungsprotokoll](CHANGELOG.md)

## Aus den Quellen bauen
```bash
npm install
npm start          # Entwicklung
npm test           # Engine-Tests
npm run test:slicer
npm run dist       # Pakete für das aktuelle System nach release/
```

## Grenzen
Constraints nur für Linienzüge; Gewinde nur als einfaches Trapezprofil; Zeitschätzung des Slicers ohne Beschleunigung; nur Marlin-G-Code. Details im Benutzerhandbuch.
