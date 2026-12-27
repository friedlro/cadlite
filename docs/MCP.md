# CadLite als MCP-Server

Mit dem MCP-Server kann ein KI-Agent (z. B. Claude) Modelle in CadLite bauen, prüfen, exportieren und slicen.

## Start
Im Projektordner (nach `npm install`):

```
npm run mcp
```

Der Server spricht das Model Context Protocol über stdin/stdout.

## In Claude Desktop eintragen
In `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "cadlite": {
      "command": "node",
      "args": ["--experimental-default-type=module", "/PFAD/ZU/cadlite/mcp/server.mjs"]
    }
  }
}
```

## Werkzeuge
| Name | Zweck |
|---|---|
| `cad_new` | leeres Projekt (Bettgröße) |
| `cad_feature_types` | alle Feature-Typen mit Standardwerten |
| `cad_add_feature` / `cad_update_feature` / `cad_remove_feature` | Verlauf bearbeiten |
| `cad_set_param` / `cad_config` | Parameter und Konfigurationen |
| `cad_state` | Features, Fehler, Parameter, Körper, Volumen |
| `cad_mass` | Masseneigenschaften |
| `cad_interference` / `cad_motion_study` | Baugruppen prüfen |
| `cad_flat_pattern` | Blech-Abwicklung (optional DXF) |
| `cad_export` | stl, 3mf, step, obj, glb |
| `cad_slice` | G-Code erzeugen |
| `cad_save` / `cad_open` | `.cadlite`-Dateien |

Dateien öffnen sich auch in der CadLite-App. Der Server schreibt dorthin, wohin der Agent es angibt – nur mit Agenten verwenden, denen du das erlaubst.
