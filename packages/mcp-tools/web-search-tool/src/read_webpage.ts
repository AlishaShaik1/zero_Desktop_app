import { ToolManifest } from '../../types';

/**
 * Strips HTML tags and extracts readable text from HTML string.
 */
function htmlToText(html: string): string {
    // Strip scripts, styles, svg
    let text = html
        .replace(/<script\b[^<]*>([\s\S]*?)<\/script>/gi, '')
        .replace(/<style\b[^<]*>([\s\S]*?)<\/style>/gi, '')
        .replace(/<svg\b[^<]*>([\s\S]*?)<\/svg>/gi, '')
        .replace(/<nav\b[^<]*>([\s\S]*?)<\/nav>/gi, '');

    // Convert common block elements to newline
    text = text.replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|article|section)>/gi, '\n');
    text = text.replace(/<br\s*\/?>/gi, '\n');

    // Strip remaining tags
    text = text.replace(/<[^>]+>/g, ' ');

    // Decode HTML entities
    text = text
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");

    // Clean whitespace
    const lines = text
        .split('\n')
        .map(line => line.trim())
        .filter(line => line.length > 0);

    return lines.join('\n').slice(0, 8000); // Up to 8000 chars of clear content
}

export const readWebpageTool: ToolManifest = {
    name: 'read_webpage',
    description: 'Fetch and read text content from any website URL (e.g. LeetCode problem, documentation, news article, blog). Returns readable text content extracted directly from the HTML without taking screenshots.',
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: {
            url: { type: 'string', description: 'The full URL of the webpage to read (e.g. https://leetcode.com/problems/two-sum/)' }
        },
        required: ['url']
    },
    execute: async (args: Record<string, unknown>) => {
        let url = String(args.url || '').trim();
        if (!url.startsWith('http://') && !url.startsWith('https://')) {
            url = 'https://' + url;
        }

        try {
            // First attempt: direct fetch
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 10000);
            const response = await fetch(url, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                    'Accept-Language': 'en-US,en;q=0.9'
                },
                signal: controller.signal
            });
            clearTimeout(timer);

            if (response.ok) {
                const html = await response.text();
                const cleanText = htmlToText(html);
                if (cleanText.length > 100) {
                    return {
                        success: true,
                        data: {
                            url,
                            text: cleanText,
                            length: cleanText.length
                        }
                    };
                }
            }
        } catch (e: any) {
            // Fallthrough to browser worker if direct fetch is blocked by SPA / JS rendering
        }

        // Second attempt: via browser worker snapshot (handles JS-heavy SPA sites like LeetCode)
        try {
            const res = await fetch('http://localhost:8765/navigate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url })
            });
            const data = await res.json();
            if (data.success && data.snapshot) {
                return {
                    success: true,
                    data: {
                        url,
                        title: data.snapshot.title,
                        text: data.snapshot.body_text,
                        interactive: data.snapshot.interactive
                    }
                };
            }
        } catch (e: any) {
            // Browser worker unavailable
        }

        return { success: false, error: `Could not fetch page text for ${url}.` };
    }
};
