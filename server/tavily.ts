import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const TAVILY_USAGE_FILE = path.join(DATA_DIR, 'tavily_usage.json');

interface TavilyUsageStore {
  monthKey: string; // YYYY-MM
  globalCreditsUsed: number;
  users: Record<string, {
    monthlyCreditsUsed: number;
    dailySearches: Record<string, number>; // YYYY-MM-DD -> count
  }>;
  failedSearchesCount: number;
}

function readTavilyStore(): TavilyUsageStore {
  const currentMonth = new Date().toISOString().slice(0, 7);
  try {
    if (fs.existsSync(TAVILY_USAGE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(TAVILY_USAGE_FILE, 'utf8'));
      if (parsed && parsed.monthKey === currentMonth) {
        return parsed;
      }
    }
  } catch {}
  return {
    monthKey: currentMonth,
    globalCreditsUsed: 0,
    users: {},
    failedSearchesCount: 0,
  };
}

function writeTavilyStore(store: TavilyUsageStore) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(TAVILY_USAGE_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch {}
}

export const TAVILY_LIMITS = {
  GLOBAL_MONTHLY_LIMIT: 800,
  SAFETY_BUFFER: 200,
  USER_MONTHLY_LIMIT: 60,
  USER_DAILY_LIMIT: 5,
};

export function getTavilyUsageSummary(userId?: string | null) {
  const store = readTavilyStore();
  const todayKey = new Date().toISOString().slice(0, 10);
  const userStat = userId ? store.users[userId] : null;
  const userMonthly = userStat ? userStat.monthlyCreditsUsed : 0;
  const userDaily = userStat && userStat.dailySearches[todayKey] ? userStat.dailySearches[todayKey] : 0;

  return {
    globalCreditsUsed: store.globalCreditsUsed,
    globalLimit: TAVILY_LIMITS.GLOBAL_MONTHLY_LIMIT,
    remainingGlobal: Math.max(0, TAVILY_LIMITS.GLOBAL_MONTHLY_LIMIT - store.globalCreditsUsed),
    userMonthlyCreditsUsed: userMonthly,
    userMonthlyLimit: TAVILY_LIMITS.USER_MONTHLY_LIMIT,
    remainingUserMonthly: Math.max(0, TAVILY_LIMITS.USER_MONTHLY_LIMIT - userMonthly),
    userDailySearchesToday: userDaily,
    userDailyLimit: TAVILY_LIMITS.USER_DAILY_LIMIT,
    remainingUserDaily: Math.max(0, TAVILY_LIMITS.USER_DAILY_LIMIT - userDaily),
    failedSearchesCount: store.failedSearchesCount,
  };
}

export function checkTavilyAccess(userId: string | null): { allowed: boolean; error?: string } {
  const store = readTavilyStore();
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey || apiKey.trim().length < 8 || apiKey === 'TAVILY_API_KEY') {
    return { allowed: false, error: 'Live web search (Tavily API) is not configured on the server.' };
  }

  if (store.globalCreditsUsed >= TAVILY_LIMITS.GLOBAL_MONTHLY_LIMIT) {
    return { allowed: false, error: 'Global monthly Tavily web search limit (800 credits) has been reached. Live search is temporarily paused.' };
  }

  if (userId) {
    const todayKey = new Date().toISOString().slice(0, 10);
    if (!store.users[userId]) {
      store.users[userId] = { monthlyCreditsUsed: 0, dailySearches: {} };
    }
    const u = store.users[userId];
    const dailyCount = u.dailySearches[todayKey] || 0;

    if (dailyCount >= TAVILY_LIMITS.USER_DAILY_LIMIT) {
      return { allowed: false, error: `You have reached your daily search limit (${TAVILY_LIMITS.USER_DAILY_LIMIT} searches per day). Please try again tomorrow.` };
    }
    if (u.monthlyCreditsUsed >= TAVILY_LIMITS.USER_MONTHLY_LIMIT) {
      return { allowed: false, error: `You have reached your monthly search allowance (${TAVILY_LIMITS.USER_MONTHLY_LIMIT} credits per month).` };
    }
  }

  return { allowed: true };
}

export async function executeTavilySearch(query: string, userId: string | null): Promise<{
  answer?: string;
  results: Array<{ title: string; url: string; content: string; published_date?: string }>;
}> {
  const apiKey = process.env.TAVILY_API_KEY;
  const store = readTavilyStore();

  try {
    const resp = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'basic',
        max_results: 5,
        include_answer: true,
      }),
      signal: AbortSignal.timeout(12000),
    });

    if (!resp.ok) {
      store.failedSearchesCount += 1;
      writeTavilyStore(store);
      throw new Error(`Tavily search API error status ${resp.status}`);
    }

    const data: any = await resp.json();
    const results = Array.isArray(data.results) ? data.results.map((r: any) => ({
      title: String(r.title || 'Web Result'),
      url: String(r.url || '#'),
      content: String(r.content || ''),
      published_date: r.published_date || undefined,
    })) : [];

    store.globalCreditsUsed += 1;
    if (userId) {
      const todayKey = new Date().toISOString().slice(0, 10);
      if (!store.users[userId]) {
        store.users[userId] = { monthlyCreditsUsed: 0, dailySearches: {} };
      }
      store.users[userId].monthlyCreditsUsed += 1;
      store.users[userId].dailySearches[todayKey] = (store.users[userId].dailySearches[todayKey] || 0) + 1;
    }
    writeTavilyStore(store);

    return {
      answer: data.answer,
      results,
    };
  } catch (err: any) {
    store.failedSearchesCount += 1;
    writeTavilyStore(store);
    throw err;
  }
}
