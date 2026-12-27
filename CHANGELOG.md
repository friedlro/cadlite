# Änderungsprotokoll

## 1.2.1
- Werkzeugleiste in gruppierte Menüs mit Untermenüs umgebaut (Datei, Bearbeiten, Erstellen, Ändern, Körper, Drucken) plus Schnellknöpfe

## 1.2.0
Funktionen nach Vorbild von SolidCraft (https://github.com/tangency-labs/solidcraft), neu umgesetzt für CadLite:
- Masseneigenschaften: Volumen, Masse (Material oder Dichte wählbar), Oberfläche, Schwerpunkt, je Körper
- Weitere Formate: OBJ- und GLB-Export (glTF), STEP-Import als Körper (zusätzlich zu STL, 3MF, STEP-Export)
- Schräge (Formschräge) an allen Seitenflächen oder gewählten Flächen; Teilen eines Körpers an einer Ebene
- Konfigurationen: benannte Parametersätze, Umschalter in der Parameterliste; Einheiten in Ausdrücken (`2 cm`, `1 in`, `90 deg`)
- Blechteile: Biegeprofil mit Dicke, Radius, K-Faktor, Flachmuster-Abwicklung mit DXF-Export
- Baugruppen: Dreh- und Schiebegelenke, Interferenzprüfung, Bewegungsstudie mit Kollisionsliste
- MCP-Server (`npm run mcp`) mit 16 Werkzeugen, damit KI-Agenten Modelle bauen, prüfen, exportieren und slicen können

## 1.1.0
- Update-Funktion (GitHub Releases), Knopf „Update“ und automatische Prüfung beim Start
- Eingebauter Slicer: Schichten, Wände, Füllung, Stützen, Skirt/Brim, Vorschau, G-Code, Start-/End-G-Code, Bett-Mesh, Bauteillüfter ein/aus
- Skizzen-Bemaßungen und Constraints, benannte Maße
- Mehrere Körper und Booleans, Kombinieren, Körper wählen
- Zeitleisten-Rollback
- Press/Pull, Loft, Sweep (auch Feder), Gewinde
- ViewCube, Schnittansicht, Überhang-Anzeige, automatische Druckausrichtung
- Pakete für Windows und macOS

## 1.0.0
- Erste Version: Skizze, Extrusion, Rotation, Verrunden, Fase, Aushöhlen, Bohrung, Spiegeln, Muster, Parameter, STL/3MF/STEP, Klick-Auswahl
