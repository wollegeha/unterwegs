# Unterwegs – Reisetagebuch fürs Wohnmobil

Web-App (PWA) für Wohnmobil-Reisen, vom Wochenende bis zum großen Urlaub.

- Reisen mit Tagen: Datum, Ort (automatisch), Tagebuchtext, Fotos mit Kommentar
- Wetter je Tag automatisch über Open-Meteo (Vorhersage wird nach dem Tag durch Messwerte ersetzt, auch nachträglich)
- Stell- und Campingplätze: Name, Art, Adresse/GPS, Preise, Dusche, Sterne (Platz, Sanitär, Stellplatzgröße, Anbindung Straße, Lage),
  Lautstärke durch Verkehr in fünf Stufen, Ver- und Entsorgung mit Kosten, Untergrund und Neigung, Ausstattung, Wiederkommen ja/nein
- Platzliste mit Suche, Filter und Sortierung; Karte aller Plätze und Karte je Reise
- Kosten je Reise (Diesel mit Litern, Maut, Fähre …), km-Stand, Verbrauch, Kosten je Nacht und je km
- Reisetagebuch als PDF mit Fotos; Datensicherung als JSON-Datei
- Alle Daten bleiben auf dem Gerät (IndexedDB)

Keine Build-Schritte: die Dateien werden direkt über GitHub Pages ausgeliefert.
Bei Änderungen `VERSION` in `sw.js` erhöhen, damit das Handy die neue Version lädt.
Kartendaten und Adressen © OpenStreetMap-Mitwirkende, Wetterdaten Open-Meteo, Karte mit Leaflet.
