'use client';

import { useEffect, useState } from 'react';
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, Sun, Wind, Droplets, RefreshCw } from 'lucide-react';

type WeatherWidgetProps = {
  location: string;
  country: string;
  language?: string;
};

type WeatherState = {
  temperature: number;
  feelsLike: number;
  humidity: number;
  windSpeed: number;
  precipitationChance: number | null;
  code: number;
  place: string;
};

const weatherIcon = (code: number) => {
  if (code === 0) return Sun;
  if ([1, 2, 3].includes(code)) return Cloud;
  if ([45, 48].includes(code)) return CloudFog;
  if ([51, 53, 55, 56, 57].includes(code)) return CloudDrizzle;
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return CloudRain;
  if ([71, 73, 75, 77, 85, 86].includes(code)) return CloudSnow;
  if ([95, 96, 99].includes(code)) return CloudLightning;
  return Cloud;
};

const conditionText = (code: number, swahili: boolean) => {
  const conditions: Record<number, [string, string]> = {
    0: ['Clear sky', 'Anga wazi'],
    1: ['Mainly clear', 'Mara nyingi wazi'],
    2: ['Partly cloudy', 'Mawingu kiasi'],
    3: ['Overcast', 'Mawingu mengi'],
    45: ['Fog', 'Ukungu'],
    48: ['Rime fog', 'Ukungu mzito'],
    51: ['Light drizzle', 'Manyunyu mepesi'],
    53: ['Drizzle', 'Manyunyu'],
    55: ['Heavy drizzle', 'Manyunyu mengi'],
    61: ['Light rain', 'Mvua nyepesi'],
    63: ['Rain', 'Mvua'],
    65: ['Heavy rain', 'Mvua kubwa'],
    80: ['Rain showers', 'Manyunyu ya mvua'],
    81: ['Rain showers', 'Manyunyu ya mvua'],
    82: ['Heavy showers', 'Mvua kubwa'],
    95: ['Thunderstorm', 'Mvua ya radi'],
    96: ['Thunderstorm with hail', 'Mvua ya radi na mvua ya mawe'],
    99: ['Severe thunderstorm', 'Dhoruba kali'],
  };
  const value = conditions[code] || ['Current conditions', 'Hali ya hewa sasa'];
  return value[swahili ? 1 : 0];
};

export function WeatherWidget({ location, country, language = 'en' }: WeatherWidgetProps) {
  const [weather, setWeather] = useState<WeatherState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshToken, setRefreshToken] = useState(0);
  const swahili = language === 'sw';

  useEffect(() => {
    if (!location?.trim()) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    const loadWeather = async () => {
      try {
        if (!weather) setLoading(true);
        const geoUrl = new URL('https://geocoding-api.open-meteo.com/v1/search');
        geoUrl.search = new URLSearchParams({ name: location.split(',')[0].trim(), count: '10', language: 'en', format: 'json' }).toString();
        const geoResponse = await fetch(geoUrl.toString(), { signal: controller.signal });
        if (!geoResponse.ok) throw new Error('Location lookup failed');
        const geoData = await geoResponse.json();
        const matches = geoData.results || [];
        const place = matches.find((item: { country?: string }) => country && item.country?.toLowerCase() === country.toLowerCase()) || matches[0];
        if (!place) throw new Error('Farm location not found');

        const forecastUrl = new URL('https://api.open-meteo.com/v1/forecast');
        forecastUrl.search = new URLSearchParams({
          latitude: String(place.latitude),
          longitude: String(place.longitude),
          current: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m',
          daily: 'precipitation_probability_max',
          forecast_days: '1',
          timezone: 'auto',
        }).toString();
        const forecastResponse = await fetch(forecastUrl.toString(), { signal: controller.signal });
        if (!forecastResponse.ok) throw new Error('Weather lookup failed');
        const forecast = await forecastResponse.json();
        if (!cancelled) {
          setWeather({
            temperature: forecast.current.temperature_2m,
            feelsLike: forecast.current.apparent_temperature,
            humidity: forecast.current.relative_humidity_2m,
            windSpeed: forecast.current.wind_speed_10m,
            precipitationChance: forecast.daily?.precipitation_probability_max?.[0] ?? null,
            code: forecast.current.weather_code,
            place: [place.name, place.admin1].filter(Boolean).join(', '),
          });
        }
      } catch (error) {
        if (!cancelled && (error as Error).name !== 'AbortError') {
          if (!weather) setWeather(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadWeather();
    const refresh = window.setInterval(loadWeather, 30 * 60 * 1000);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(refresh);
    };
  }, [location, country, swahili, refreshToken]);

  if (loading) {
    return (
      <div className="flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-border/70 bg-muted/70 px-2 py-1.5 text-muted-foreground sm:gap-2 sm:rounded-xl sm:py-2">
        <RefreshCw className="h-4 w-4 animate-spin" />
        <span className="truncate text-[10px] sm:text-xs">{swahili ? 'Inapakia hali ya hewa…' : 'Loading weather…'}</span>
      </div>
    );
  }

  if (!weather) {
    return (
      <div className="flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-border/70 bg-muted/70 px-2 py-1.5 text-muted-foreground sm:gap-2 sm:rounded-xl sm:py-2">
        <Cloud className="h-4 w-4" />
        <span className="truncate text-[10px] sm:text-xs">{swahili ? 'Hali ya hewa haipatikani' : 'Weather unavailable'}</span>
      </div>
    );
  }

  const Icon = weatherIcon(weather.code);
  return (
    <div
      className="flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/90 px-2 py-1.5 text-emerald-950 shadow-sm sm:min-w-[13rem] sm:gap-3 sm:rounded-xl sm:px-3 sm:py-2.5"
      title={`${weather.place} · ${conditionText(weather.code, swahili)}`}
      aria-label={`Weather in ${weather.place}: ${Math.round(weather.temperature)} degrees, ${conditionText(weather.code, swahili)}`}
    >
      <Icon className="h-5 w-5 shrink-0 text-emerald-700 sm:h-7 sm:w-7" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5">
          <span className="font-display text-xl font-bold tabular-nums sm:text-2xl">{Math.round(weather.temperature)}°</span>
          <span className="truncate text-[10px] font-medium text-foreground sm:text-xs">{conditionText(weather.code, swahili)}</span>
        </div>
        <p className="truncate text-[9px] text-emerald-700 sm:text-[10px]">{weather.place}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-emerald-800">
          <span className="flex items-center gap-1 whitespace-nowrap"><Droplets className="h-3 w-3" />{weather.humidity}%</span>
          {weather.precipitationChance !== null && <span className="whitespace-nowrap">{swahili ? 'Mvua' : 'Rain'} {weather.precipitationChance}%</span>}
          <span className="flex items-center gap-1 whitespace-nowrap"><Wind className="h-3 w-3" />{Math.round(weather.windSpeed)} km/h</span>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setRefreshToken((value) => value + 1)}
        disabled={loading}
        aria-label={swahili ? 'Sasisha hali ya hewa' : 'Refresh weather'}
        title={swahili ? 'Sasisha hali ya hewa' : 'Refresh weather'}
        className="ml-0 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground sm:ml-1 sm:h-8 sm:w-8 transition-colors hover:bg-emerald-100 hover:text-emerald-950 disabled:opacity-50"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
      </button>
    </div>
  );
}
