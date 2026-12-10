export async function fetchJsonSafe<T>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const response = await fetch(input, init);
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return {
      ok: response.ok,
      status: response.status,
      data: null,
    };
  }

  try {
    const data = (await response.json()) as T;
    return {
      ok: response.ok,
      status: response.status,
      data,
    };
  } catch {
    return {
      ok: response.ok,
      status: response.status,
      data: null,
    };
  }
}
