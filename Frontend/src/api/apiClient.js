/**
 * MakeSite AI - Centralized API Client
 * 
 * Centralizes all HTTP communication with the backend API.
 * Supports configurable base URL, structured error handling, and typed helper methods.
 */

export const API_BASE_URL =
  (typeof import.meta !== "undefined" && import.meta.env?.VITE_API_URL) ||
  // Production (Vercel) serves the API from the same origin under /api
  (import.meta.env?.PROD ? "/api" : "http://127.0.0.1:8000");

const AUTH_TOKEN_KEY = "makesite_auth_token";

/**
 * Get stored authentication session token.
 */
export function getAuthToken() {
  if (typeof window !== "undefined") {
    return localStorage.getItem(AUTH_TOKEN_KEY);
  }
  return null;
}

/**
 * Save authentication session token to localStorage.
 */
export function setAuthToken(token) {
  if (typeof window !== "undefined") {
    if (token) {
      localStorage.setItem(AUTH_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(AUTH_TOKEN_KEY);
    }
  }
}

/**
 * Remove stored authentication session token.
 */
export function clearAuthToken() {
  if (typeof window !== "undefined") {
    localStorage.removeItem(AUTH_TOKEN_KEY);
  }
}

/**
 * Generate a lightweight, unique client-side request tracing ID.
 */
export function generateClientRequestId() {
  return `req_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

export class ApiError extends Error {
  constructor(message, status, data, requestId = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
    this.detail = data?.detail || data?.error || message;
    this.requestId = requestId || data?.request_id || null;
    this.field = data?.field || null;
  }

  /**
   * Returns a friendly, safe display message with Request ID attached for debugging.
   */
  getUserMessage() {
    if (this.requestId) {
      return `${this.detail} (Request ID: ${this.requestId})`;
    }
    return this.detail;
  }
}

/**
 * Universal request wrapper for fetch with JSON handling, request ID tracking, auto-auth header, and rich error mapping.
 */
export async function apiRequest(endpoint, options = {}) {
  const url = endpoint.startsWith("http")
    ? endpoint
    : `${API_BASE_URL}${endpoint.startsWith("/") ? "" : "/"}${endpoint}`;

  const { headers = {}, body, ...customConfig } = options;

  // Preserve existing X-Request-ID or generate new client tracing ID
  const requestId = headers["X-Request-ID"] || generateClientRequestId();

  // Attach Authorization header automatically if session token exists
  const authHeaders = {};
  const token = getAuthToken();
  if (token && !headers["Authorization"] && !headers["authorization"]) {
    authHeaders["Authorization"] = `Bearer ${token}`;
  }

  const config = {
    ...customConfig,
    headers: {
      "Content-Type": "application/json",
      "X-Request-ID": requestId,
      ...authHeaders,
      ...headers,
    },
  };

  if (body !== undefined && typeof body !== "string") {
    config.body = JSON.stringify(body);
  } else if (body !== undefined) {
    config.body = body;
  }

  const response = await fetch(url, config);

  let data = null;
  const contentType = response.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  } else {
    try {
      data = await response.text();
    } catch {
      data = null;
    }
  }

  // Extract server-assigned or reflected request ID
  const responseRequestId =
    response.headers.get("X-Request-ID") ||
    (data && typeof data === "object" ? data.request_id : null) ||
    requestId;

  if (!response.ok) {
    const errorMsg =
      data?.detail ||
      data?.error ||
      (typeof data === "string" && data.trim()
        ? data
        : `Request failed with status ${response.status}`);

    throw new ApiError(errorMsg, response.status, data, responseRequestId);
  }

  return data;
}

// ---------------------------------------------------------------------------
// Dedicated API Endpoint Methods
// ---------------------------------------------------------------------------

/**
 * Check backend health and Groq API readiness.
 * GET /health
 */
export async function checkHealth() {
  return apiRequest("/health", { method: "GET" });
}

/**
 * Fetch available website templates and themes.
 * GET /templates
 */
export async function getTemplates() {
  return apiRequest("/templates", { method: "GET" });
}

/**
 * Extract structured business information from a natural language prompt/brief.
 * POST /extract
 * @param {string} description - The user description of the business
 */
export async function extractBusinessInfo(description) {
  return apiRequest("/extract", {
    method: "POST",
    body: { description },
  });
}

/**
 * Validates and updates a single missing/ambiguous business field.
 * POST /update-business
 * @param {object} businessData - The current validated business data
 * @param {string} field - The key of the field being clarified (e.g. 'contact')
 * @param {string} value - The clarified answer provided by the user
 */
export async function updateBusinessInfo(businessData, field, value) {
  return apiRequest("/update-business", {
    method: "POST",
    body: {
      business_data: businessData,
      field,
      value,
    },
  });
}

/**
 * Generate full section-by-section marketing copy for the website.
 * POST /generate-content
 * @param {object} businessData - Complete validated business details
 */
export async function generateWebsiteContent(businessData) {
  return apiRequest("/generate-content", {
    method: "POST",
    body: businessData,
  });
}

/**
 * Server-render complete production-ready HTML with responsive CSS and templates.
 * POST /generate-html
 * @param {object} businessData - Complete business data
 * @param {object} content - Section copy (hero, services, features, faqs, etc.)
 * @param {string} templateId - Target template ID (e.g. 'modern-dark')
 */
export async function generateWebsiteHtml(businessData, content, templateId) {
  return apiRequest("/generate-html", {
    method: "POST",
    body: {
      business_data: businessData,
      content,
      template_id: templateId,
    },
  });
}

/**
 * AI-assisted polish and rephrase for any copy section.
 * POST /rephrase-section
 * @param {object} params
 * @param {string} params.section - Section name (hero_title, about, etc.)
 * @param {string} params.text - Original text to polish
 * @param {string} params.businessName - Name of the business
 * @param {string} params.category - Business category
 * @param {string} [params.style] - Tone style (e.g. "modern and punchy")
 */
export async function rephraseSection({
  section,
  text,
  businessName,
  category,
  style = "modern and punchy",
}) {
  return apiRequest("/rephrase-section", {
    method: "POST",
    body: {
      section,
      text,
      business_name: businessName,
      category,
      style,
    },
  });
}

// ---------------------------------------------------------------------------
// Authentication & User Profile API Methods
// ---------------------------------------------------------------------------

export async function registerUser({ email, name, password }) {
  const data = await apiRequest("/auth/register", {
    method: "POST",
    body: { email, name, password },
  });
  if (data?.token) {
    setAuthToken(data.token);
  }
  return data;
}

export async function loginUser({ email, password }) {
  const data = await apiRequest("/auth/login", {
    method: "POST",
    body: { email, password },
  });
  if (data?.token) {
    setAuthToken(data.token);
  }
  return data;
}

export async function fetchCurrentUser() {
  return apiRequest("/auth/me", { method: "GET" });
}

export async function logoutUser() {
  try {
    await apiRequest("/auth/logout", { method: "POST" });
  } catch (err) {
    console.warn("Logout request failed:", err);
  } finally {
    clearAuthToken();
  }
  return { success: true };
}

// ---------------------------------------------------------------------------
// Saved Projects & History API Methods
// ---------------------------------------------------------------------------

export async function saveProject({
  title,
  category,
  location,
  templateId,
  businessData,
  websiteContent,
}) {
  return apiRequest("/projects/save", {
    method: "POST",
    body: {
      title,
      category,
      location,
      template_id: templateId,
      business_data: businessData,
      website_content: websiteContent,
    },
  });
}

export async function fetchUserProjects() {
  return apiRequest("/projects", { method: "GET" });
}

export async function fetchProjectById(projectId) {
  return apiRequest(`/projects/${projectId}`, { method: "GET" });
}

export async function deleteProjectById(projectId) {
  return apiRequest(`/projects/${projectId}`, { method: "DELETE" });
}

// ---------------------------------------------------------------------------
// Training Prompts Dataset & Stats
// ---------------------------------------------------------------------------

export async function fetchTrainingStats() {
  return apiRequest("/training-prompts/stats", { method: "GET" });
}

const apiClient = {
  API_BASE_URL,
  ApiError,
  request: apiRequest,
  getAuthToken,
  setAuthToken,
  clearAuthToken,
  checkHealth,
  getTemplates,
  extractBusinessInfo,
  updateBusinessInfo,
  generateWebsiteContent,
  generateWebsiteHtml,
  rephraseSection,
  registerUser,
  loginUser,
  fetchCurrentUser,
  logoutUser,
  saveProject,
  fetchUserProjects,
  fetchProjectById,
  deleteProjectById,
  fetchTrainingStats,
};

export default apiClient;
