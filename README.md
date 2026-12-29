# Obergeschosskarte fürs Wall Panel

Eine Obergeschoss-Seite für Home Assistant, gebaut für ein Wall Panel (1280 × 1024, quer). Eine einzige Karte füllt die ganze Ansicht und zeigt Waschmaschine und Trockner im Detail, darunter Licht und Rollos je Raum. Gedacht für Geräte von Siemens, Bosch, Neff und Gaggenau über die Integration **Home Connect**.

![Vorschau mit Beispieldaten, hell](docs/vorschau.png)

![Vorschau mit Beispieldaten, dunkel](docs/vorschau-dunkel.png)

![Fenster zum Einstellen und Starten](docs/vorschau-fenster.png)

*Vorschau mit Beispieldaten.*

Aussehen wie die anderen Wall-Panel-Karten, siehe [docs/design-system.md](docs/design-system.md).

## Was die Karte zeigt

- **Kopfzeile:** was läuft und wie lange noch, „Waschmaschine fertig · Trockner ist frei“, i-Dos nachfüllen, brennende Lichter, rechts „Fertig um“.
- **Waschmaschine:** Restzeit im Ring, Programm, Endzeit, Temperatur, Schleudern, VarioPerfect, i-Dos 1 und 2 (Füllstand und eingestellte Menge), Tür.
- **Trockner:** Restzeit im Ring, Programm, Endzeit, Trocknungsziel, Tür, Fernstart.
- **Bedienen:** Strom, Stopp (fragt einmal nach), Weiter. Antippen eines Programms öffnet das Fenster mit allen Einstellungen und „Fertig um“; erst „Starten“ startet das Gerät. Bei einem anderen Programm gelten dessen Vorgaben, solange nichts gewählt ist.
- **Licht und Rollos:** eine Kachel je Raum, dazu „Alle Lichter aus“ und „Alle Rollos auf/zu“.

Starten geht nur, wenn am Gerät **Fernstart** eingeschaltet ist. Ein ausgeschaltetes Gerät ist für Home Connect oft nicht erreichbar; die Karte zeigt dann „Nicht verbunden“. Läuft das Gerät und die Karte zeigt trotzdem „Keine Daten“, lädt **Neu verbinden** die Integration Home Connect neu (nur für Benutzer mit Administratorrechten; bekannter Fehler [home-assistant/core#196882](https://github.com/home-assistant/core/issues/196882)).

## Einbau über HACS

1. HACS → Menü oben rechts → **Benutzerdefinierte Repositories**.
2. `https://github.com/renespeaker/ha-og-card` eintragen, Typ **Dashboard**.
3. „ha-og-card“ herunterladen und den Browser neu laden.

## Ansicht anlegen

Vollständiges Beispiel: [examples/wandpanel.yaml](examples/wandpanel.yaml).

| Option | Bedeutung |
|---|---|
| `theme` | `light`, `dark` oder `auto` (Standard, folgt Home Assistant) |
| `rooms` | Liste der Räume mit `name`, `light` (auch `switch.*`) und `cover`, beides einzeln oder als Liste. Ohne `rooms` entfällt die Zeile |
| `rooms_title` | Überschrift der Zeile, Standard „Licht und Rollos“ |
| `devices.washer` / `devices.dryer` | Gerätename oder device_id, falls die Karte ein Gerät nicht findet; `false` blendet es aus |
| `programs.washer` / `programs.dryer` | Programme für die Knöpfe (Name wie in Home Assistant oder Schlüssel), sonst die ersten 8 bzw. 12 |
| `height` | Höhe der Karte, Standard ganze Ansicht |

## Entwicklung

```sh
npm test                 # Logik-Tests
npm run build            # dist/ha-og-card.js aus src/ bauen
node test/preview.mjs    # Vorschaubilder (Playwright)
```
