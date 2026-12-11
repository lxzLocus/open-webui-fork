import { readable } from 'svelte/store';

// Providers that report spend (OpenRouter, LiteLLM, ...) put it in usage in USD.
export const getUsageCostUsd = (usage: unknown): number | null => {
	if (!usage || typeof usage !== 'object') return null;
	const u = usage as Record<string, unknown>;
	const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

	const direct = num(u.cost) ?? num(u.total_cost);
	if (direct !== null) return direct;

	const parts = [u.input_cost ?? u.prompt_cost, u.output_cost ?? u.completion_cost]
		.map(num)
		.filter((v): v is number => v !== null);
	return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
};

// Sums every response in the chat, other branches included: those were paid for too.
export const getHistoryCostUsd = (history: any): number | null => {
	let total: number | null = null;
	for (const message of Object.values(history?.messages ?? {}) as any[]) {
		if (message?.role !== 'assistant') continue;
		const cost = getUsageCostUsd(message?.usage);
		if (cost !== null) total = (total ?? 0) + cost;
	}
	return total;
};

const FALLBACK_USD_JPY = 150;
const RATE_CACHE_KEY = 'usdJpyRate';
const RATE_TTL_MS = 12 * 60 * 60 * 1000;

const readCachedRate = (): { rate: number; at: number } | null => {
	try {
		const cached = JSON.parse(localStorage.getItem(RATE_CACHE_KEY) ?? 'null');
		return typeof cached?.rate === 'number' && typeof cached?.at === 'number' ? cached : null;
	} catch {
		return null;
	}
};

// USD→JPY rate, refreshed at most twice a day; falls back to a fixed rate offline.
export const usdJpyRate = readable<number>(FALLBACK_USD_JPY, (set) => {
	if (typeof window === 'undefined') return;
	const cached = readCachedRate();
	if (cached) set(cached.rate);
	if (cached && Date.now() - cached.at < RATE_TTL_MS) return;

	fetch('https://open.er-api.com/v6/latest/USD')
		.then((res) => (res.ok ? res.json() : null))
		.then((data) => {
			const rate = data?.rates?.JPY;
			if (typeof rate === 'number' && rate > 0) {
				set(rate);
				localStorage.setItem(RATE_CACHE_KEY, JSON.stringify({ rate, at: Date.now() }));
			}
		})
		.catch(() => {});
});

export const formatUsd = (usd: number): string => {
	if (usd === 0) return '$0';
	const digits = usd >= 1 ? 2 : usd >= 0.01 ? 3 : 4;
	const text = usd.toFixed(digits);
	return Number(text) === 0 ? '<$0.0001' : `$${text}`;
};

export const formatJpy = (usd: number, rate: number): string => {
	const jpy = usd * rate;
	if (jpy === 0) return '¥0';
	if (jpy >= 100) return `¥${Math.round(jpy).toLocaleString('ja-JP')}`;
	if (jpy >= 1) return `¥${jpy.toFixed(1)}`;
	const text = jpy.toFixed(2);
	return Number(text) === 0 ? '<¥0.01' : `¥${text}`;
};

export const formatCost = (usd: number, rate: number): string =>
	`${formatUsd(usd)} (${formatJpy(usd, rate)})`;
