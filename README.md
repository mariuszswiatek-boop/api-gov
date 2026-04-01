# Interfejs HistoriaPojazdu przez proxy

Minimalny projekt full-stack:
- frontend: czysty HTML/CSS/JS,
- backend: Node.js + Express proxy do API HistoriaPojazdu.

## Struktura

- `backend/` - lokalne API proxy i klient upstream.
- `frontend/` - prosty interfejs z formularzem i sekcjami wynikow.

## Wymagania

- Node.js 20+.

## Konfiguracja backendu

1. Skopiuj plik:
   - `cp backend/.env.example backend/.env`
2. W razie potrzeby zmien zmienne:
   - `PORT` - port backendu (domyslnie `3000`)
   - `CORS_ORIGIN` - adres frontendu (domyslnie `http://localhost:4173`)
   - `HISTORIA_BASE_URL` - upstream API
   - `HISTORIA_TIMEOUT_MS` - timeout upstream
   - `HISTORIA_NF_WID` - opcjonalny naglowek `NF_WID`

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

## Endpoint lokalny

`POST /api/search`

Przykladowy payload:

```json
{
  "registrationNumber": "WX12345",
  "VINNumber": "WVWZZZ1JZXW000001",
  "firstRegistrationDate": "2018-04-21"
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
    "carfax": { "ok": true, "data": {}, "error": null },
    "autodna": { "ok": false, "data": null, "error": { "status": 403 } },
    "timeline": { "ok": true, "data": {}, "error": null }
  }
}
```

## Ograniczenia i ryzyka

- API HistoriaPojazdu nie jest publicznym stabilnym API integracyjnym.
- Wywolania zaleza od sesji, ciasteczek i tokenu XSRF po stronie `moj.gov.pl`.
- Mozliwe sa blokady antybot/WAF i okresowe `403`.
- Kontrakt endpointow moze sie zmieniac bez zapowiedzi.

## Checklista testow manualnych

- [ ] Backend startuje (`npm run dev`) i endpoint `GET /api/health` odpowiada JSON-em.
- [ ] Frontend laduje formularz i waliduje pola lokalnie.
- [ ] `POST /api/search` z poprawnym payloadem zwraca sekcje `vehicle/carfax/autodna/timeline`.
- [ ] `POST /api/search` z blednym payloadem zwraca `400` i `VALIDATION_ERROR`.
- [ ] Po bledzie upstream (`403/5xx`) frontend pokazuje stan bledu, a aplikacja nie crashuje.
