export interface D1Error {
  code?: number;
  message: string;
}

export interface D1QueryResult<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta?: Record<string, unknown>;
}

export interface D1ApiResponse<T = Record<string, unknown>> {
  success: boolean;
  errors?: D1Error[];
  messages?: unknown[];
  result?: D1QueryResult<T>[];
}

/**
 * Server-side helper for executing parameterized SQL queries against Cloudflare D1 HTTP API.
 */
export async function queryD1<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const databaseId = process.env.CLOUDFLARE_D1_DATABASE_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;

  if (!accountId || !databaseId || !apiToken) {
    const missing = [
      !accountId && 'CLOUDFLARE_ACCOUNT_ID',
      !databaseId && 'CLOUDFLARE_D1_DATABASE_ID',
      !apiToken && 'CLOUDFLARE_API_TOKEN',
    ]
      .filter(Boolean)
      .join(', ');
    throw new Error(`Missing Cloudflare D1 environment variable(s): ${missing}`);
  }

  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiToken}`,
    },
    body: JSON.stringify({ sql, params }),
    cache: 'no-store',
  });

  let data: D1ApiResponse<T>;
  try {
    data = (await response.json()) as D1ApiResponse<T>;
  } catch (parseErr) {
    throw new Error(
      `Cloudflare D1 HTTP ${response.status}: Failed to parse JSON response (${(parseErr as Error).message})`
    );
  }

  if (!response.ok || data.success === false) {
    const errorMsg =
      data.errors && data.errors.length > 0
        ? data.errors.map((e) => (e.code ? `[${e.code}] ${e.message}` : e.message)).join('; ')
        : `HTTP ${response.status} ${response.statusText}`;
    throw new Error(`Cloudflare D1 query failed: ${errorMsg}`);
  }

  const firstResult = data.result?.[0];
  if (firstResult && firstResult.success === false) {
    throw new Error('Cloudflare D1 statement execution failed');
  }

  return firstResult?.results ?? [];
}
