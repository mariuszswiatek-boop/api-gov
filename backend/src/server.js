import "dotenv/config";
import express from "express";
import cors from "cors";
import { randomUUID } from "node:crypto";
import { HistoriaPojazduClient } from "./historiaPojazduClient.js";

const app = express();
const port = Number(process.env.PORT || 3000);

function buildAllowedOrigins() {
  const configuredOrigins = String(process.env.CORS_ORIGIN || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  const defaults = [
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "http://localhost:3000",
    "http://127.0.0.1:3000"
  ];
  return new Set([...defaults, ...configuredOrigins]);
}

const allowedOrigins = buildAllowedOrigins();

const client = new HistoriaPojazduClient({
  baseUrl: process.env.HISTORIA_BASE_URL,
  timeoutMs: Number(process.env.HISTORIA_TIMEOUT_MS || 15000),
  nfWid: process.env.HISTORIA_NF_WID || ""
});
const sourceApiBaseUrl =
  process.env.HISTORIA_BASE_URL ||
  "https://moj.gov.pl/nforms/api/HistoriaPojazdu/1.0.20";

const OPENAPI_SPEC = {
  openapi: "3.0.3",
  info: {
    title: "HistoriaPojazdu Proxy API",
    version: "1.0.0",
    description: "Lokalny backend proxy dla API HistoriaPojazdu."
  },
  servers: [{ url: "http://localhost:3000" }],
  paths: {
    "/api/health": {
      get: {
        summary: "Sprawdzenie stanu backendu i sesji upstream",
        responses: {
          200: {
            description: "Status backendu i odpowiedzi z upstream API"
          }
        }
      }
    },
    "/api/search": {
      post: {
        summary: "Pobranie danych pojazdu",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["registrationNumber", "VINNumber", "firstRegistrationDate"],
                properties: {
                  registrationNumber: {
                    type: "string",
                    description: "Numer rejestracyjny, np. DW7KF26"
                  },
                  VINNumber: {
                    type: "string",
                    description: "Numer VIN"
                  },
                  firstRegistrationDate: {
                    type: "string",
                    description: "Data: YYYY-MM-DD lub DD.MM.YYYY",
                    example: "01.09.2020"
                  }
                }
              },
              examples: {
                default: {
                  value: {
                    registrationNumber: "DW7KF26",
                    VINNumber: "NMTBZ3BE00R054354",
                    firstRegistrationDate: "01.09.2020"
                  }
                }
              }
            }
          }
        },
        responses: {
          200: {
            description: "Czesciowy lub pelny sukces",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    requestId: { type: "string" },
                    ok: { type: "boolean" },
                    sourceApi: { type: "string" },
                    results: { type: "object" }
                  }
                }
              }
            }
          },
          400: {
            description: "Blad walidacji payloadu"
          },
          502: {
            description: "Blad sesji lub upstream API"
          }
        }
      }
    }
  }
};

function normalizeDateInput(rawDate) {
  const value = String(rawDate || "").trim();
  if (!value) {
    return "";
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }

  const dotOrDashMatch = value.match(/^(\d{2})[.-](\d{2})[.-](\d{4})$/);
  if (!dotOrDashMatch) {
    return "";
  }

  const [, day, month, year] = dotOrDashMatch;
  return `${year}-${month}-${day}`;
}

app.use(
  cors({
    origin(origin, callback) {
      // Allow same-machine tools (curl/postman) without Origin header.
      if (!origin) {
        callback(null, true);
        return;
      }

      if (allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }

      callback(null, false);
    }
  })
);
app.use(express.json({ limit: "100kb" }));

app.get("/openapi.json", (_req, res) => {
  res.json(OPENAPI_SPEC);
});

app.get("/docs", (_req, res) => {
  res.type("html").send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>HistoriaPojazdu Proxy API Docs</title>
    <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
    <script>
      window.ui = SwaggerUIBundle({
        url: "/openapi.json",
        dom_id: "#swagger-ui"
      });
    </script>
  </body>
</html>`);
});

function validateSearchPayload(payload) {
  const errors = [];
  const registrationNumber = String(payload?.registrationNumber || "").trim();
  const VINNumber = String(payload?.VINNumber || "").trim();
  const firstRegistrationDate = normalizeDateInput(payload?.firstRegistrationDate);

  if (!registrationNumber || registrationNumber.length < 3) {
    errors.push("registrationNumber is required and must have at least 3 characters");
  }

  if (!VINNumber || VINNumber.length < 6) {
    errors.push("VINNumber is required and must have at least 6 characters");
  }

  if (!firstRegistrationDate) {
    errors.push(
      "firstRegistrationDate must be in format YYYY-MM-DD or DD.MM.YYYY"
    );
  }

  return {
    errors,
    payload: {
      registrationNumber,
      VINNumber,
      firstRegistrationDate
    }
  };
}

async function safeCall(callFn) {
  try {
    const data = await callFn();
    return { ok: true, data, error: null };
  } catch (error) {
    return { ok: false, data: null, error };
  }
}

app.get("/api/health", async (_req, res) => {
  const initData = await safeCall(() => client.ensureSession());
  const isActive = await safeCall(() => client.getIsActive());

  res.json({
    ok: initData.ok,
    initData,
    isActive
  });
});

app.post("/api/search", async (req, res) => {
  const requestId = randomUUID();
  const { errors, payload } = validateSearchPayload(req.body);

  if (errors.length > 0) {
    return res.status(400).json({
      requestId,
      ok: false,
      errorType: "VALIDATION_ERROR",
      errors
    });
  }

  const session = await safeCall(() => client.ensureSession());
  if (!session.ok) {
    return res.status(502).json({
      requestId,
      ok: false,
      errorType: "SESSION_ERROR",
      error: session.error
    });
  }

  const [vehicle, carfax, autodna, timeline] = await Promise.all([
    safeCall(() => client.getVehicleData(payload)),
    safeCall(() => client.getCarfaxData(payload)),
    safeCall(() => client.getAutodnaData(payload)),
    safeCall(() => client.getTimelineData(payload))
  ]);

  const results = { vehicle, carfax, autodna, timeline };
  const hasAnySuccess = Object.values(results).some((result) => result.ok);
  const statusCode = hasAnySuccess ? 200 : 502;

  const response = {
    requestId,
    ok: hasAnySuccess,
    sourceApi: sourceApiBaseUrl,
    results
  };

  if (!hasAnySuccess) {
    response.errorType = "UPSTREAM_ERROR";
  }

  console.log(
    JSON.stringify({
      event: "search_completed",
      requestId,
      hasAnySuccess,
      statuses: {
        vehicle: vehicle.ok,
        carfax: carfax.ok,
        autodna: autodna.ok,
        timeline: timeline.ok
      }
    })
  );

  return res.status(statusCode).json(response);
});

app.listen(port, () => {
  console.log(`HistoriaPojazdu proxy listening on http://localhost:${port}`);
});
