import https from 'https';
import { ToolManifest } from '../../types';

function fetchWeather(location: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const url = `https://wttr.in/${encodeURIComponent(location)}?format=j1`;
        https.get(url, { headers: { 'User-Agent': 'Zero-Assistant/1.0' } }, (res) => {
            let data = '';
            res.on('data', c => data += c);
            res.on('end', () => resolve(data));
            res.on('error', reject);
        }).on('error', reject);
    });
}

export const weatherTool: ToolManifest = {
    name: 'weather',
    description: 'Get real weather data for any location. Returns current temperature, conditions, humidity, wind, and 3-day forecast. Use for: "what\'s the weather", "will it rain", "forecast for tomorrow", "weather in <city>".',
    isDestructive: false,
    argsSchema: {
        type: 'object',
        properties: {
            location: { type: 'string', description: 'City name or location, e.g. "London", "New York", "Mumbai". Leave empty for local weather.' }
        },
        required: []
    },
    execute: async (args: Record<string, unknown>) => {
        const location = String(args.location || '');
        try {
            const raw = await fetchWeather(location || 'auto');
            const data = JSON.parse(raw);
            const current = data.current_condition?.[0];
            const area = data.nearest_area?.[0];
            const forecast = data.weather || [];

            const city = area?.areaName?.[0]?.value || location || 'Your location';
            const country = area?.country?.[0]?.value || '';

            const result = {
                location: `${city}, ${country}`.trim().replace(/,\s*$/, ''),
                current: {
                    temp_c: current?.temp_C + '°C',
                    temp_f: current?.temp_F + '°F',
                    feels_like: current?.FeelsLikeC + '°C',
                    condition: current?.weatherDesc?.[0]?.value,
                    humidity: current?.humidity + '%',
                    wind_kmph: current?.windspeedKmph + ' km/h',
                    visibility: current?.visibility + ' km',
                },
                forecast: forecast.slice(0, 3).map((day: any) => ({
                    date: day.date,
                    max_c: day.maxtempC + '°C',
                    min_c: day.mintempC + '°C',
                    condition: day.hourly?.[4]?.weatherDesc?.[0]?.value || '',
                    rain_chance: day.hourly?.[4]?.chanceofrain + '%',
                }))
            };
            return { success: true, data: result };
        } catch (err: any) {
            return { success: false, error: `Weather fetch failed: ${err.message}. Check internet connection.` };
        }
    }
};
