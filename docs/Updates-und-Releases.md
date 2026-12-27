# Updates und Releases

## Für Anwender
Knopf **⟳ Update** (Gruppe „Datei“) fragt GitHub nach der neuesten Version. Beim Start prüft CadLite nach etwa 8 Sekunden zusätzlich im Hintergrund und meldet sich nur, wenn es etwas Neues gibt.

| System | Verhalten |
|---|---|
| Linux AppImage | lädt das Update herunter und startet neu (nach Rückfrage) |
| Windows (Installer-Version) | lädt das Update herunter und installiert es (nach Rückfrage) |
| Linux .deb, macOS, Windows-ZIP | meldet die neue Version und öffnet die Download-Seite; manuell installieren |

Projekte und Einstellungen liegen nicht in der App und bleiben beim Update erhalten. Im Entwicklungsmodus (`npm start`) gibt es keine Updates.

## Für Entwickler: neue Version veröffentlichen
1. Änderungen nach `main` bringen, `npm test` und `npm run test:slicer` laufen lassen.
2. Version in `package.json` erhöhen (z. B. `1.2.0`), `CHANGELOG.md` ergänzen, committen und pushen.
3. Tag setzen und pushen:
   ```bash
   git tag v1.2.0
   git push origin v1.2.0
   ```
4. Der Workflow `.github/workflows/release.yml` baut auf Linux, Windows und macOS und legt AppImage, .deb, Windows-Installer und ZIP, macOS-DMG und ZIP sowie die Update-Dateien (`latest*.yml`) in ein GitHub-Release.
5. Das Release als „Latest“ veröffentlichen (steht zunächst als Entwurf, wenn electron-builder es so anlegt).

Die installierte App erkennt das Release über `latest.yml`/`latest-linux.yml` (Windows, AppImage) bzw. über die GitHub-API (übrige Systeme).

### Lokal veröffentlichen
```bash
export GH_TOKEN=<Token mit Repo-Recht>
npm run release
```
Unter Linux lässt sich der Windows-Installer nur mit Wine bauen; dafür den Workflow benutzen.

### Signierung
Die Pakete sind nicht signiert. macOS-Gatekeeper und Windows-SmartScreen warnen deshalb beim ersten Start. Automatische Updates auf macOS erfordern ein Apple-Entwicklerzertifikat und Notarisierung; ohne diese bleibt es bei „melden und manuell laden“. Ein Windows-Codesigning-Zertifikat entfernt die SmartScreen-Warnung.

### Update-Quelle ändern
Eintrag `build.publish` in `package.json` (Anbieter, Besitzer, Repository) und die Konstante `REPO` in `main.js`.
