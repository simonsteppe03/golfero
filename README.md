# Golfero

Een eenvoudige golf-app (PWA) om scores bij te houden tussen twee spelers, met een jaarklassement, records, gewandelde kilometers, het weer op de baan en een afstandsmeter met GPS.

- Gewone HTML, CSS en JavaScript, zonder build-stap.
- Werkt offline nadat de app één keer geopend is.
- Alle gegevens blijven lokaal op het toestel (`localStorage`). Er wordt niets naar een server gestuurd, behalve de weeropvraging bij [Open-Meteo](https://open-meteo.com/).

## Installeren op een iPhone
1. Open de link van de app in **Safari**.
2. Tik op het deel-icoon (vierkantje met pijl omhoog) en kies **Zet op beginscherm**.
3. Open Golfero voortaan via het icoon op het beginscherm.

## Lokaal bekijken
```
python -m http.server 8123
```
Open daarna http://127.0.0.1:8123.

## Een nieuwe versie uitbrengen
Verhoog `VERSION` in `sw.js`, anders blijft de oude versie in de cache. De iPhone neemt de nieuwe versie over wanneer de app daarna een tweede keer geopend wordt.

Baangegevens Cleydael: officiële scorekaart van de club. Locatie: © OpenStreetMap-bijdragers.
