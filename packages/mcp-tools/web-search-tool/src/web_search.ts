import { ToolManifest } from '../../types';

const GATEWAY_URL = process.env.ZERO_SEARCH_GATEWAY_URL ?? 'https://search-server-theta.vercel.app';
const API_KEY = process.env.ZERO_SEARCH_KEY;

async function duckDuckGoSearch(query: string): Promise<any> {
    try {
        const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
        const res = await fetch(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });
        if (!res.ok) return null;
        const html = await res.text();
        const results: { title: string; snippet: string; url: string }[] = [];
        const matches = html.matchAll(/<a class="result__snippet[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g);
        const titleMatches = [...html.matchAll(/<a class="result__url[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];

        let i = 0;
        for (const match of matches) {
            const rawSnippet = match[2].replace(/<[^>]+>/g, '').trim();
            const titleMatch = titleMatches[i];
            const rawTitle = titleMatch ? titleMatch[2].replace(/<[^>]+>/g, '').trim() : 'Search Result';
            const resultUrl = match[1];
            if (rawSnippet) {
                results.push({ title: rawTitle, snippet: rawSnippet, url: resultUrl });
            }
            i++;
            if (results.length >= 5) break;
        }

        if (results.length > 0) {
            const answer = results.map(r => `• ${r.title}\n  ${r.snippet}`).join('\n\n');
            return { answer, provider: 'duckduckgo_html' };
        }
    } catch {
        // Fallback failed
    }
    return null;
}

export const webSearchTool: ToolManifest = {
    name: 'web_search',
    description: 'Search the web for current information, code solutions, LeetCode problem details, or news. Returns text results with sources.',
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: { query: { type: 'string' } },
        required: ['query'],
    },
    execute: async (args: Record<string, unknown>) => {
        const query = String(args.query || '');
        if (API_KEY) {
            try {
                const response = await fetch(`${GATEWAY_URL}/search`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-API-Key': API_KEY },
                    body: JSON.stringify({ q: query }),
                });
                if (response.ok) {
                    const data = await response.json();
                    return {
                        success: true,
                        data: {
                            answer: data.answer,
                            confidence: data.answer_confidence,
                            provider: data.provider_used,
                        },
                    };
                }
            } catch {
                // Try fallback
            }
        }

        // Fallback to DuckDuckGo search if API_KEY is missing or server error
        const ddg = await duckDuckGoSearch(query);
        if (ddg) {
            return {
                success: true,
                data: {
                    answer: ddg.answer,
                    provider: ddg.provider
                }
            };
        }

        return { success: false, error: 'Web search failed. Try using read_webpage directly with a URL.' };
    },
};

export function registerWebSearchTool(registry: any) {
    registry.register(webSearchTool);
}

