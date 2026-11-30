# Changelog

## 0.1.0 (2026-11-30)

First release.

- Command "Normalize caliber in selection": rewrites caliber names to one of 293 standard names
  (`9mm Luger` -> `9×19mm Parabellum`) and leaves any other text alone.
- Command "Insert cost per round": appends `— $0.38/rd` to selected ammo lines that have a price and a round
  count, or asks for price, rounds and an optional ammo title in a dialog.
- Command "Range log table": inserts a Markdown range log table (date, firearm, caliber, ammo, rounds, distance,
  notes), pre-filled from a selected firearm or ammo title.
- Tools menu "GunsNPrices" and editor context menu entries for the commands.
- Settings: currency symbol, optional links from calibers to GunsNPrices price comparison pages (off by default).
- Works offline: no network requests, no telemetry.
