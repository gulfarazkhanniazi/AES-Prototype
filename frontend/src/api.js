const BASE = "/api";

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.message || `Request failed (${res.status})`);
  }
  return json;
}

export const api = {
  health: () => request("/health"),
  listProducts: () => request("/products"),
  getProduct: (idOrSku) => request(`/products/${encodeURIComponent(idOrSku)}`),
  createProduct: (body) =>
    request("/products", { method: "POST", body: JSON.stringify(body) }),
  listSuspects: (idOrSku) =>
    request(`/products/${encodeURIComponent(idOrSku)}/suspects`),
  addSuspects: (idOrSku, body) =>
    request(`/products/${encodeURIComponent(idOrSku)}/suspects`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  preview: (body) =>
    request("/classify/preview", { method: "POST", body: JSON.stringify(body) }),
  apply: (body) =>
    request("/classify/apply", { method: "POST", body: JSON.stringify(body) }),
  resetSuspects: () => request("/demo/reset-suspects", { method: "POST", body: "{}" }),
  unlabelAll: () => request("/demo/unlabel-all", { method: "POST", body: "{}" }),
};
