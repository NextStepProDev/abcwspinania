# abcwspinania — aplikacja

Next.js 16 (App Router, TypeScript, Tailwind 4, Turbopack) z **Payload 3**
działającym wewnątrz. Strona, panel i API to jeden proces.

## Uruchomienie

```bash
npm ci
npm run migrate    # wymaga bazy: docker compose up -d w katalogu wyżej
npm run dev
```

- strona — <http://localhost:3000>
- panel — <http://localhost:3000/admin>

Gdy baza przestanie odpowiadać, działająca strona pokazuje ostatnią dobrą treść,
a gdy jej nie ma — ekran błędu z przyciskiem. Pusta treść powstaje tylko przy
budowaniu obrazu. Patrz `src/lib/contentSource.ts`; czy baza odpowiada, mówi
`/healthz`.

## Struktura

```
src/
├── app/
│   ├── robots.ts        ← MUSI być tutaj, nie w grupie tras (patrz CLAUDE.md)
│   ├── manifest.ts      ← tak samo
│   ├── healthz/         ← czy baza odpowiada (HEALTHCHECK, monitor)
│   ├── (frontend)/      ← strona, zapisy, konta uczestników, og, sitemap, icon
│   └── (payload)/       ← panel i API (boilerplate Payloada)
├── collections/         ← co jest w bazie i w panelu; lista w index.ts
├── globals/             ← teksty podstron i ustawienia; lista w index.ts
├── lib/                 ← treść, zapisy, maile, uprawnienia, limity
├── migrations/          ← commitowane, stosowane przez workflow Deploy
└── payload-types.ts     ← GENEROWANE, commitowane, pilnowane w CI
```

## Kontrole przed wypchnięciem

```bash
npm run lint
npm run format:check
npx tsc --noEmit
npm test
npm run build
npm run audit                                  # bramka BLOKUJĄCA w CI
npm run generate:types && git diff --exit-code src/payload-types.ts
```

Zasady projektu i wnioski z poprzednich wdrożeń: [`../CLAUDE.md`](../CLAUDE.md).
