# CadLite – Benutzerhandbuch

## 1. Oberfläche
- **Oben:** Menüleiste mit Untermenüs: *Datei* (mit Exportieren), *Bearbeiten*, *Erstellen* (Grundkörper, Formen, Blech), *Ändern* (Muster & Spiegeln, Transformieren), *Körper* (Baugruppe) und *Drucken*. Rechts daneben stehen Schnellknöpfe für Skizze, Rückgängig, Wiederholen und Slicer. Esc oder ein Klick daneben schließt ein Menü.
- **Links:** *Verlauf* (die parametrische Historie), *Parameter* und *Druckbett*.
- **Mitte:** 3D-Ansicht mit Ansichtsleiste (Iso, Vorne, Oben, Rechts, Einpassen, Bett, Kanten, Gitter, Achsen, Schnitt, Überhang, Ausrichten) und ViewCube.
- **Rechts:** *Eigenschaften* des gewählten Features.
- **Unten:** Statuszeile mit Maßen, Volumen, PLA-Gewicht und Prüfung gegen das Druckbett.

### Navigation
Mausrad zoomt, Mittelmaus verschiebt, Shift + Mittelmaus dreht (alternativ links drehen, rechts verschieben). Ein Klick auf eine Fläche des **ViewCube** (oben rechts) springt in die Ansicht.

### Tastatur
| Taste | Wirkung |
|---|---|
| Strg+N / O / S | Neu / Öffnen / Speichern |
| Strg+Z / Strg+Y | Rückgängig / Wiederholen |
| Enter | Skizze oder Auswahl beenden |
| Esc | Abbrechen |
| Entf | Gewähltes Feature löschen |
| Pfeil hoch/runter in Zahlenfeldern | Wert ändern (Shift ×10, Alt ×0,1) |

## 2. Parameter und Ausdrücke
Unter *Parameter* mit **+** einen Namen und Wert anlegen, z. B. `breite = 40`. Jedes Zahlenfeld akzeptiert Ausdrücke wie `breite/2 + 3`. Ändert man den Parameter, rechnet das ganze Modell neu.

## 3. Verlauf und Zeitleiste
- Klick auf ein Feature öffnet seine Eigenschaften. Symbole: 👁 ausblenden, ▲▼ Reihenfolge, ✕ löschen.
- **⏪ Rollback:** setzt das Modell auf den Stand dieses Schrittes zurück, spätere Schritte werden abgeblendet. Neue Features werden an der orangen Marke eingefügt. Klick auf die Marke springt zum Ende. Export und Slicer verwenden den zurückgerollten Stand, daher vor dem Export zum Ende springen.

## 4. Skizzen
**Skizze** wählt eine Ebene (XY, XZ, YZ), **Auf Fläche** skizziert auf einer angeklickten ebenen Fläche.

Werkzeuge: Rechteck, Kreis, Vieleck, Linienzug (mit Raster-Fang), *Aussparung* (zieht die Form ab). Enter beendet, Esc bricht ab. Doppelklick auf eine Skizze im Verlauf öffnet sie erneut.

Eine Skizze wird mit *Extrusion* oder *Rotation* zum Körper.

### Maße
Blaue Maßlabels erscheinen an allen Formen. Anklicken, Wert oder Ausdruck eintippen, Enter. Beim Kreis wird der Durchmesser angezeigt.

### Constraints (Linienzüge)
Werkzeug **⟂ Constraints**: Segmente oder Ecken anklicken, dann **H** (waagrecht), **V** (senkrecht), **∥**, **⟂**, **＝** (gleich lang), **Länge** oder **Fix** (Punkt festhalten). Graue Längenlabels lassen sich anklicken, um ein Längenmaß zu setzen. Badges lassen sich anklicken, um den Constraint zu entfernen. Beim Schließen eines Linienzugs werden waagrechte und senkrechte Segmente automatisch als H/V gesetzt. Im Eigenschaften-Panel stehen die Freiheitsgrade („voll bestimmt“ bei 0) und Fehler bei widersprüchlichen Constraints.

### Benannte Maße
Formen heißen R1, K1, V1, L1 …; ihre Maße sind in Ausdrücken nutzbar: `R1_w`, `R1_h`, `K1_r`, `L1_len0`. So hängen Features voneinander ab.

## 5. Features
| Feature | Beschreibung |
|---|---|
| Quader, Zylinder, Kugel, Kegel | Grundkörper. Der Quader ist in X/Y zentriert, Z gibt die Unterkante an. |
| Extrusion, Rotation | aus einer Skizze |
| Verrunden, Fase | Kanten anklicken (orange = gewählt, nochmal klicken = abwählen) |
| Aushöhlen | offene Fläche(n) anklicken. Neben verrundeten Kanten schlägt es in OpenCascade fehl: Aushöhlen im Verlauf vor das Verrunden schieben. |
| Bohrung | auf die Fläche klicken; Radius, Tiefe, optional Senkung |
| Press/Pull | ebene Fläche anklicken, Abstand eingeben (negativ = eindrücken) |
| Loft | Übergang zwischen zwei Profilen (Rechteck, Kreis, Vieleck) |
| Sweep | Kreis- oder Rechteckprofil entlang eines Linienzugs (je Zeile `x y z`) oder einer Schraubenlinie (Feder) |
| Gewinde | Außengewinde (Bolzen) oder Innengewinde (schneidet in eine Bohrung mit Radius = Nennradius − Tiefe). Einfaches Trapezprofil, kein ISO-Gewinde; für den Druck Spiel einplanen und Steigung ab etwa 1,5 mm |
| Spiegeln, Muster | Spiegelung, lineares und kreisförmiges Muster |
| Bewegen, Skalieren | Verschieben, Drehen, Skalieren |
| Aufs Bett | legt das Teil mittig auf Z = 0 |

Der halbtransparente „Geisterkörper“ zeigt beim Auswählen den Zustand vor dem Feature. Auswahlen bleiben auch nach Maßänderungen erhalten.

## 6. Mehrere Körper
Bei Quader, Zylinder, Kugel, Kegel und Skizze die Operation **Neuer Körper** wählen. Die Körper sind im Verlauf als K1, K2 … markiert; der neueste ist aktiv.
- **Kombinieren (⊕):** aktiver Körper wird mit einem anderen vereinigt, abgezogen oder geschnitten.
- **Körper wählen (☝):** macht einen anderen Körper aktiv; Verrunden, Aushöhlen usw. wirken auf den aktiven Körper.
- Getrennte Körper werden zusammen angezeigt, exportiert und gesliced.

## 7. Ansicht und Druckvorbereitung
- **✂ Schnitt:** Schnittebene entlang X/Y/Z, Schieberegler, „umkehren“.
- **⚠ Überhang:** Flächen über 50° Überhang rot; die Fläche steht in der Statuszeile.
- **🧭 Ausrichten:** prüft die sechs Hauptlagen und hängt bei Bedarf Drehung plus „Aufs Bett“ an, damit wenig Überhang entsteht.

## 8. Export und Projekte
- **STL** und **3MF** für jeden Slicer (Cura, Prusa, Bambu), **STEP** für andere CAD-Programme.
- Projekte als `.cadlite` (JSON); Slicer-Einstellungen werden mit gespeichert.
- Das Druckbett (Standard Ender 3: 220 × 220 × 250 mm) ist links einstellbar.

## 9. Slicer
Siehe [Slicer-Handbuch](Slicer.md).

## 10. Weitere Werkzeuge (ab Version 1.2)

### Masse
Knopf **Masse**: Volumen, Gewicht, Oberfläche und Schwerpunkt, gesamt und je Körper. Material (PLA, PETG, ABS, Aluminium, Stahl …) oder eigene Dichte wählbar. Das Gewicht gilt für massives Material; gedruckt ist das Teil leichter.

### Schräge und Teilen
- **Schräge**: neigt die Seitenflächen um einen Winkel zur Entformrichtung. Positiv macht das Teil nach oben schmaler. Die „neutrale Ebene“ (Höhe) bleibt unverändert. Alle Seitenflächen oder einzelne per Klick.
- **Teilen**: schneidet den aktiven Körper an einer Ebene. „Beide“ ergibt zwei Körper, sonst bleibt eine Seite.

### Konfigurationen und Einheiten
Unter den Parametern: **Konfig.** wählen oder mit ＋ eine neue aus den aktuellen Werten anlegen. Werte ändern gilt dann nur für die gewählte Konfiguration; „Standard“ zeigt die Basiswerte. In Feldern gehen Einheiten: `2 cm`, `1.5 in`, `10 ft`, `90 deg`, `1 rad` (Länge in mm, Winkel in Grad).

### Blech
Feature **Blech**: Die Mittellinie des Blechs als Punkte `x z` (je Zeile), dazu Dicke, innerer Biegeradius, Breite und K-Faktor (0,44 üblich). Die Ecken werden zu Biegungen. Unter den Feldern steht die Abwicklung; **Flachmuster als DXF** speichert Kontur und Biegelinien. Schenkel müssen mindestens so lang sein wie der Biegeanteil (sonst Fehlermeldung).

### Gelenke und Baugruppe
1. Mit „Neuer Körper“ weitere Teile anlegen.
2. **Gelenk** wählen: Körper, Art (Dreh- oder Schiebegelenk), Drehpunkt, Achse und Wert. Den Wert als Parameter angeben, z. B. `winkel`.
3. **Baugruppe**: prüft Überschneidungen und fährt in der **Bewegungsstudie** einen Parameter von … bis … durch. Ein Klick auf eine Zeile übernimmt den Wert.

### Import und Export
**Import** liest STEP-Dateien als Körper. Zusätzlich zu STL, 3MF und STEP gibt es **OBJ** und **GLB**.

### MCP-Server
Siehe `docs/MCP.md`.

## 11. Updates
Siehe [Updates und Releases](Updates-und-Releases.md). Kurz: Knopf **Update** in der Gruppe „Datei“; beim Start prüft CadLite zusätzlich im Hintergrund.

## 12. Bekannte Grenzen
- Constraints nur für Linienzüge, nicht zwischen verschiedenen Formen.
- Sweep mit Linienzug hat scharfe Ecken (Übergang „rund“ nur an Knicken).
- Berechnung läuft im Hauptthread; bei sehr vielen Features kurz träge.
- Überlappende Körper werden im Slicer als Vereinigung mit Even-Odd-Regel behandelt; vorher *Kombinieren*.

- STEP-Import liefert Körper ohne Verlauf; Skizzen daraus entstehen nicht. STL lässt sich nicht importieren.
- Blech: gerade Profile mit Biegungen in einer Ebene, keine Ecken-Reliefs oder Laschen.
- Gelenke bewegen Körper nur; es gibt keine automatische Kopplung mehrerer Gelenke.
