# Tilbudsavis med flere sider

Expo-appen kan vise en tilbudsavis direkte i appen når hvert tilbud i `data/offers.json` har et `pages`-felt med direkte HTTPS-bildelenker, i riktig siderekkefølge.

```json
{
  "id": "butikk-uke-xx",
  "chain": "MENY",
  "title": "Kundeavis",
  "imageUrl": "https://example.org/cover.jpg",
  "url": "https://example.org/avis",
  "pages": [
    "https://example.org/page-1.jpg",
    "https://example.org/page-2.jpg"
  ],
  "validFrom": "2026-11-16",
  "validTo": "2026-11-22"
}
```

Eksempellenkene er ikke virkelige. **Ikke legg inn generiske nettsidebilder som avisforsider.** Kontroller at hver kilde er en faktisk avisside, og at bruken er tillatt. Innhentingsskriptet trenger fortsatt en pålitelig bildekilde og må utvides for å fylle `pages` automatisk.

## Automatisk publisering fra en godkjent kilde

Sett `OFFERS_FEED_URL` som en repository variable under **Settings → Secrets and variables → Actions**.
Verdien skal peke direkte til en godkjent HTTPS-kilde som leverer hele katalogen som JSON med `updatedAt`
(ISO-tidsstempel som økes ved hver publisering) og `offers` (liste med avisobjekter som over). Hvis kilden
krever Bearer-token, legg det inn som Actions-secret `OFFERS_FEED_TOKEN`.

Hver avis trenger en unik `id`, en `chain`, minst én direkte HTTPS-bildeside i `pages` og en `validTo`.
`validFrom` og `publish` kan oppgis for å styre når avisen vises. Datoer uten klokkeslett brukes i
`Europe/Oslo`, og `validTo` inkluderer hele den oppgitte dagen. Geografiske felter videreføres fra
kilden. Oppgi verifisert dekning kun når kilden kan dokumentere den.

Kjør **Actions → Update offers → Run workflow** på `main` for å prøve kilden. Jobben publiserer
til `data/offers.json` når katalogen er gyldig. Ved tilgangsfeil, ugyldig innhold eller manglende
konfigurasjon beholdes den siste publiserte filen, og Actions viser årsaken.
