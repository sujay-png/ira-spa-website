// src/lib/graphql/client.ts

export const WP_BASE_URL = import.meta.env.PUBLIC_WP_BASE_URL || "https://dashboard.iraspa.in";
export const WP_GRAPHQL_URL = `${WP_BASE_URL}/graphql`;

const MAX_CONCURRENT = 3;
let activeRequests = 0;
const waitQueue: Array<() => void> = [];

function acquireSlot(): Promise<void> {
	if (activeRequests < MAX_CONCURRENT) {
		activeRequests++;
		return Promise.resolve();
	}
	return new Promise((resolve) => {
		waitQueue.push(() => {
			activeRequests++;
			resolve();
		});
	});
}

function releaseSlot(): void {
	activeRequests = Math.max(0, activeRequests - 1);
	const next = waitQueue.shift();
	if (next) next();
}

export async function fetchGraphQL<T = any>(query: string, variables = {}, retries = 2): Promise<T | null> {
	await acquireSlot();
	try {
		for (let attempt = 0; attempt <= retries; attempt++) {
			const controller = new AbortController();
			const timeoutId = setTimeout(() => controller.abort(), 25000);
			try {
				const res = await fetch(WP_GRAPHQL_URL, {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						Accept: "application/json",
					},
					body: JSON.stringify({ query, variables }),
					signal: controller.signal,
				});
				clearTimeout(timeoutId);

				if (!res.ok) {
					console.error(`[graphql] Responded with ${res.status}`);
					if (res.status >= 500 && attempt < retries) {
						await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
						continue;
					}
					return null;
				}

				const json = await res.json();
				if (json.errors) {
					console.error("[graphql] Errors:", json.errors);
					return null;
				}
				return json.data as T;
			} catch (err) {
				clearTimeout(timeoutId);
				console.error(`[graphql] Network Error (attempt ${attempt + 1}/${retries + 1}):`, err);
				if (attempt < retries) {
					await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
					continue;
				}
				return null;
			}
		}
		return null;
	} finally {
		releaseSlot();
	}
}
