const BACKEND_URL = `${window.location.protocol}//${window.location.hostname}:3000`;

const form = document.getElementById("search-form");
const stateEl = document.getElementById("state");
const submitButton = document.getElementById("submit-button");
const resultNodes = {
  vehicle: document.getElementById("result-vehicle"),
  carfax: document.getElementById("result-carfax"),
  autodna: document.getElementById("result-autodna"),
  timeline: document.getElementById("result-timeline")
};

function setState(type, message) {
  stateEl.className = `state ${type}`;
  stateEl.textContent = message;
}

function clearState() {
  stateEl.className = "state hidden";
  stateEl.textContent = "";
}

function setLoading(loading) {
  submitButton.disabled = loading;
  submitButton.textContent = loading ? "Pobieranie..." : "Pobierz dane";
}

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

function validatePayload(payload) {
  const errors = [];
  if (!payload.registrationNumber || payload.registrationNumber.length < 3) {
    errors.push("Numer rejestracyjny musi mieć co najmniej 3 znaki.");
  }
  if (!payload.VINNumber || payload.VINNumber.length < 6) {
    errors.push("VIN musi mieć co najmniej 6 znakow.");
  }
  if (!payload.firstRegistrationDate) {
    errors.push(
      "Data pierwszej rejestracji musi byc w formacie YYYY-MM-DD lub DD.MM.YYYY."
    );
  }
  return errors;
}

function renderSection(sectionKey, sectionResult) {
  if (!sectionResult) {
    resultNodes[sectionKey].textContent = "Brak danych";
    return;
  }

  resultNodes[sectionKey].textContent = JSON.stringify(sectionResult, null, 2);
}

function renderResults(responseJson) {
  renderSection("vehicle", responseJson?.results?.vehicle || null);
  renderSection("carfax", responseJson?.results?.carfax || null);
  renderSection("autodna", responseJson?.results?.autodna || null);
  renderSection("timeline", responseJson?.results?.timeline || null);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearState();

  const payload = {
    registrationNumber: form.registrationNumber.value.trim().toUpperCase(),
    VINNumber: form.VINNumber.value.trim().toUpperCase(),
    firstRegistrationDate: normalizeDateInput(form.firstRegistrationDate.value)
  };

  const validationErrors = validatePayload(payload);
  if (validationErrors.length > 0) {
    setState("error", validationErrors.join(" "));
    return;
  }

  try {
    setLoading(true);
    setState("loading", "Trwa pobieranie danych z lokalnego proxy...");

    const response = await fetch(`${BACKEND_URL}/api/search`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    const responseJson = await response.json();
    renderResults(responseJson);

    if (!response.ok || !responseJson.ok) {
      setState(
        "error",
        `Blad wywolania API: ${responseJson.errorType || "UNKNOWN_ERROR"}`
      );
      return;
    }

    setState("success", "Dane zostaly pobrane poprawnie.");
  } catch (error) {
    setState("error", `Blad sieci: ${error.message}`);
  } finally {
    setLoading(false);
  }
});
