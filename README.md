# Interfejs HistoriaPojazdu przez proxy

Minimalny projekt full-stack:

- frontend: czysty HTML/CSS/JS,
- backend: Node.js + Express jako lokalny proxy do API HistoriaPojazdu.

## Struktura

- `backend/` - lokalne API proxy, logika sesji/XSRF i dokumentacja OpenAPI.
- `frontend/` - prosty interfejs z formularzem i sekcjami wynikow.
- `bulk_search.py` - skrypt do masowych wywolan `POST /api/search` i zapisu raportu do JSON.

## Wymagania

- Node.js 20+.
- Python 3.10+ (tylko do `bulk_search.py`).

## Konfiguracja backendu

1. Skopiuj plik:
   - `cp backend/.env.example backend/.env`
2. W razie potrzeby zmien zmienne:
   - `PORT` - port backendu (domyslnie `3000`)
   - `CORS_ORIGIN` - dodatkowe originy CORS, rozdzielone przecinkiem
   - `HISTORIA_BASE_URL` - upstream API
   - `HISTORIA_TIMEOUT_MS` - timeout upstream
   - `HISTORIA_NF_WID` - opcjonalny naglowek `NF_WID` (zwykle nie trzeba ustawiac)

Domyslnie backend dopuszcza originy:

- `http://localhost:4173`
- `http://127.0.0.1:4173`
- `http://localhost:3000`
- `http://127.0.0.1:3000`

## Uruchomienie

### Backend

```bash
cd backend
npm install
npm run dev
```

Backend bedzie dostepny pod `http://localhost:3000`.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Frontend bedzie dostepny pod `http://localhost:4173`.

## Endpointy lokalne

- `GET /api/health` - szybki status backendu i sesji upstream.
- `POST /api/search` - pobranie danych pojazdu.
- `GET /openapi.json` - specyfikacja OpenAPI 3.0.3.
- `GET /docs` - Swagger UI dla lokalnego API.

## Format danych i walidacja

`POST /api/search` wymaga:

- `registrationNumber`
- `VINNumber`
- `firstRegistrationDate`

Pole `firstRegistrationDate` akceptuje:

- `YYYY-MM-DD` (np. `2020-09-01`)
- `DD.MM.YYYY` (np. `01.09.2020`)
- `DD-MM-YYYY` (np. `01-09-2020`)

Backend normalizuje date do formatu `YYYY-MM-DD` przed wyslaniem do upstream.

Przykladowy payload:

```json
{
  "registrationNumber": "DW7KF26",
  "VINNumber": "NMTBZ3BE00R054354",
  "firstRegistrationDate": "01.09.2020"
}
```

Przykladowa odpowiedz:

```json
{
  "requestId": "uuid",
  "ok": true,
  "sourceApi": "https://moj.gov.pl/nforms/api/HistoriaPojazdu/1.0.20",
  "results": {
    "vehicle": { "ok": true, "data": {}, "error": null },
    "carfax": { "ok": false, "data": null, "error": { "status": 401 } },
    "autodna": { "ok": false, "data": null, "error": { "status": 401 } },
    "timeline": { "ok": true, "data": {}, "error": null }
  }
}
```

Uwaga: `ok=true` oznacza, ze przynajmniej jedna sekcja danych zwrocila sukces.

## Testy

Uruchomienie testow backendu:

```bash
cd backend
npm test
```

Aktualnie jest test integracyjny warmupu sesji/XSRF dla klienta upstream.

## Masowe wywolania (Python)

Skrypt `bulk_search.py` sluzy do szybkiego testu obciazeniowego lokalnego endpointu i zapisu pelnego raportu do pliku JSON.

Przyklad 100 wywolan:

```bash
python3 bulk_search.py --count 100 --concurrency 10 --output bulk_search_results_100.json
```

Przyklad uruchomienia z katalogu `backend/`:

```bash
python3 ../bulk_search.py --count 100 --concurrency 10 --output bulk_search_results_100.json
```

Wynikowy plik zawiera:

- `config` - parametry uruchomienia,
- `summary` - agregaty (success rate, czasy, first failure),
- `results` - szczegoly kazdego requestu.

## Ograniczenia i ryzyka

- API HistoriaPojazdu nie jest publicznym stabilnym API integracyjnym.
- Wywolania zaleza od sesji, ciasteczek i tokenu XSRF po stronie `moj.gov.pl`.
- Mozliwe sa blokady antybot/WAF, rate-limit i okresowe `403/406/502`.
- Kontrakt endpointow upstream moze sie zmieniac bez zapowiedzi.

## Checklista testow manualnych

- [ ] Backend startuje (`npm run dev`) i endpoint `GET /api/health` odpowiada JSON-em.
- [ ] Frontend laduje formularz i waliduje pola lokalnie.
- [ ] `POST /api/search` z poprawnym payloadem zwraca sekcje `vehicle/carfax/autodna/timeline`.
- [ ] `POST /api/search` akceptuje date `YYYY-MM-DD` i `DD.MM.YYYY`.
- [ ] `GET /docs` laduje Swagger UI, a `GET /openapi.json` zwraca spec.
- [ ] `python3 bulk_search.py --count 20 --concurrency 5` zapisuje raport JSON.
- [ ] `POST /api/search` z blednym payloadem zwraca `400` i `VALIDATION_ERROR`.
- [ ] Po bledzie upstream (`403/5xx`) frontend pokazuje stan bledu, a aplikacja nie crashuje.
