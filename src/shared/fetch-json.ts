export async function fetchJsonSafe<T>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data: T | null }> {
  let response: Response;
  try {
    response = await fetch(input, init);
  } catch {
    return {
      ok: false,
      status: 0,
      data: null,
    };
  }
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
