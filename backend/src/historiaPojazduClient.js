import axios from "axios";
import { wrapper } from "axios-cookiejar-support";
import { CookieJar } from "tough-cookie";

const DEFAULT_HEADERS = {
  Accept: "application/json, text/plain, */*",
  "Content-Type": "application/json; charset=UTF-8",
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36"
};

function normalizeError(error) {
  if (!error.response) {
    return {
      code: "NETWORK_ERROR",
      status: 0,
      message: error.message
    };
  }

  const responseData = error.response.data;
  const apiMessage =
    typeof responseData === "object" && responseData?.message
      ? responseData.message
      : error.message;

  return {
    code: "HTTP_ERROR",
    status: error.response.status,
    message: apiMessage
  };
}

function isSessionWarmupError(error) {
  const status = Number(error?.status || 0);
  const message = String(error?.message || "");

  return status === 403 || status === 406 || message.includes("XSRF-TOKEN");
}

export class HistoriaPojazduClient {
  constructor({
    baseUrl = "https://moj.gov.pl/nforms/api/HistoriaPojazdu/1.0.20",
    timeoutMs = 15000,
    nfWid = ""
  } = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.timeoutMs = timeoutMs;
    this.nfWid = nfWid;
    this.jar = new CookieJar();
    this.http = wrapper(
      axios.create({
        baseURL: this.baseUrl,
        timeout: this.timeoutMs,
        withCredentials: true,
        jar: this.jar,
        headers: { ...DEFAULT_HEADERS }
      })
    );
  }

  async ensureSession() {
    try {
      return await this.getInitData();
    } catch (error) {
      // `get()` already throws normalized errors, but handle raw axios errors too.
      const normalized =
        error && typeof error === "object" && "status" in error && "code" in error
          ? error
          : normalizeError(error);

      if (!isSessionWarmupError(normalized)) {
        throw normalized;
      }

      try {
        await this.warmupSession();
        return await this.getInitData();
      } catch (warmupError) {
        throw normalizeError(warmupError);
      }
    }
  }

  async warmupSession() {
    const origin = new URL(this.baseUrl).origin;
    const appName = "HistoriaPojazdu";
    this.nfWid ||= `${appName}:${Date.now()}`;
    const warmupHttp = wrapper(
      axios.create({
        timeout: this.timeoutMs,
        withCredentials: true,
        jar: this.jar,
        headers: { ...DEFAULT_HEADERS }
      })
    );

    await warmupHttp.get(
      `${origin}/nforms/engine/ng/index?xFormsAppName=${appName}`
    );
    await warmupHttp.post(
      `${origin}/nforms/engine/ng/index?xFormsAppName=${appName}`,
      new URLSearchParams({ NF_WID: this.nfWid }).toString(),
      {
        headers: {
          ...DEFAULT_HEADERS,
          "Content-Type": "application/x-www-form-urlencoded"
        }
      }
    );
  }

  async getInitData() {
    return this.get("/init-data");
  }

  async getIsActive() {
    return this.get("/isActive");
  }

  async close() {
    return this.get("/close");
  }

  async get(path) {
    try {
      const headers = await this.buildHeaders();
      const response = await this.http.get(path, { headers });
      return response.data;
    } catch (error) {
      throw normalizeError(error);
    }
  }

  async post(path, payload) {
    try {
      const headers = await this.buildHeaders();
      const response = await this.http.post(path, payload, { headers });
      return response.data;
    } catch (error) {
      throw normalizeError(error);
    }
  }

  async getVehicleData(payload) {
    return this.post("/data/vehicle-data", payload);
  }

  async getCarfaxData(payload) {
    return this.post("/data/carfax-data", payload);
  }

  async getAutodnaData(payload) {
    return this.post("/data/autodna-data", payload);
  }

  async getTimelineData(payload) {
    return this.post("/data/timeline-data", payload);
  }

  async buildHeaders() {
    const cookieString = await this.jar.getCookieString(this.baseUrl);
    const xsrfToken = this.extractCookie(cookieString, "XSRF-TOKEN");

    return {
      ...DEFAULT_HEADERS,
      ...(this.nfWid ? { NF_WID: this.nfWid } : {}),
      ...(xsrfToken ? { "X-XSRF-TOKEN": decodeURIComponent(xsrfToken) } : {})
    };
  }

  extractCookie(cookieHeader, name) {
    const parts = cookieHeader
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean);

    for (const part of parts) {
      if (part.startsWith(`${name}=`)) {
        return part.slice(name.length + 1);
      }
    }

    return "";
  }
}
