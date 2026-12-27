# CadLite-Slicer

Der Slicer ist eingebaut (Knopf **🧅 Slicer**) und erzeugt Marlin-G-Code, getestet auf den Ender-3-Standard. Das Teil muss auf dem Bett liegen (Z = 0, ggf. *Aufs Bett*) und aufs Druckbett passen.

## Ablauf
1. Teil fertig modellieren, ggf. mit **🧭 Ausrichten** drucktauglich drehen.
2. **🧅 Slicer** öffnen, Profil wählen, Werte anpassen.
3. **▶ Slicen**, Vorschau mit dem Schichtregler prüfen.
4. **💾 G-Code speichern** und auf SD-Karte oder per OctoPrint zum Drucker.

Einstellungen werden im Projekt (`.cadlite`) gespeichert.

## Profile
Standard 0,2 mm · Fein 0,12 mm · Schnell 0,28 mm · Stabil (viel Füllung) · Entwurf 0,32 mm.

## Einstellungen
| Gruppe | Werte |
|---|---|
| Qualität | Schichthöhe, erste Schicht, Linienbreite |
| Wände & Haut | Wände, Deckschichten, Bodenschichten |
| Füllung | Prozent, Muster Gitter oder Linien |
| Temperatur & Kühlung | Düse, Düse 1. Schicht, Bett, **Bauteillüfter ein/aus**, Lüfter %, Lüfter ab Schicht |
| Geschwindigkeit | Drucken, Außenwand, Füllung, erste Schicht, Leerfahrt (mm/s) |
| Bett-Mesh | kein Mesh, gespeichertes Mesh laden, UBL-Slot laden, neu vermessen |
| Rückzug | Länge, Tempo |
| Haftung & Stützen | Keine, Skirt oder Brim; Stützen mit Grenzwinkel |
| Material | Filament-Durchmesser, Fluss, Dichte |

### Bauteillüfter ausschalten
Unter „Temperatur & Kühlung“ das Häkchen **Bauteillüfter einschalten** entfernen (oder Lüfter auf 0 %). Im G-Code steht dann kein `M106`, am Anfang nur `M107`. Sinnvoll für Filamente, die keine Kühlung vertragen (z. B. ABS/ASA).

### Bett-Mesh
| Auswahl | G-Code |
|---|---|
| Kein Mesh | nichts |
| Gespeichertes Mesh laden (Standard) | `M501`, `M420 S1` |
| UBL-Mesh aus Slot laden | `G29 L<Slot>`, `M420 S1` |
| Neu vermessen | `G29`, `M420 S1` |

Der Platzhalter `{mesh}` steht im Standard-Start direkt nach `G28`.

## Start- und End-G-Code
Beide Texte sind frei bearbeitbar (Knopf „Standard“ stellt zurück). Leer bedeutet Standard. Platzhalter:

`{mesh} {nozzle} {firstNozzle} {bed} {bedX} {bedY} {primeEnd} {layer}`

Standard-Start: Bett und Düse heizen, `G28`, Mesh laden, Einzugslinie am Bettrand. Standard-Ende: Lüfter und Heizungen aus, Z anheben, Bett vorfahren, Motoren aus.

## Vorschau
Farben: Außenwand, Innenwand, Boden/Decke, Füllung, Stützen, Skirt/Brim, optional Leerfahrten (blau). „Modell zeigen“ blendet das Modell über den Pfaden ein.
Angezeigt werden Druckzeit (grobe Schätzung ohne Beschleunigung), Filamentlänge und Gewicht.

## Funktionsweise und Grenzen
- Schichten werden mit Even-Odd-Füllung geschnitten; Wände und Haut mit Polygon-Offsets (Clipper).
- Stützen entstehen unter Überhängen über dem Grenzwinkel („überall“, auch auf dem Modell). Eine Stützgrenzfläche wird nicht verdichtet.
- Keine Z-Naht-Steuerung, kein adaptives Schichtprofil, keine Brücken-Sonderbehandlung, kein Ironing, keine Gyroid-Füllung.
- Der Code ist für Marlin-Drucker mit absoluter Extrusion (M82) und Bett-Ursprung an der Ecke gedacht. Für andere Drucker den Start-/End-G-Code und das Druckbett anpassen.
- Erst klein und beaufsichtigt testen.
