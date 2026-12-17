export type Row = Record<string, any>;
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export async function api(
  method: string,
  data: Row = {},
  signal?: AbortSignal,
) {
  const response = await fetch("/api/" + method, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", "x-crm": "1" },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    if (response.status === 401 && method !== "login" && method !== "data")
      location.reload();
    const info = await response.json().catch(() => ({}));
    throw new ApiError(
      info.error || "Server unavailable. Please try again.",
      response.status,
    );
  }
  return response.json();
}
