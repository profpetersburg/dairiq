'use client';

import { useEffect, useState } from 'react';
import { useFeatureAvailability } from '@/lib/feature-availability';
import { weatherSearchInput, chooseWeatherPlace } from '@/lib/farm-weather';
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, Sun, Moon, CloudMoon, Wind, Droplets, RefreshCw } from 'lucide-react';

type WeatherWidgetProps = {
  location: string;
  town?: string | null;
  county?: string | null;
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
  isDay: boolean;
  place: string;
};

const weatherIcon = (code: number, isDay: boolean) => {
  if (code === 0) return isDay ? Sun : Moon;
  if ([1, 2].includes(code)) return isDay ? Cloud : CloudMoon;
  if (code === 3) return Cloud;
  if ([45, 48].includes(code)) return CloudFog;
  if ([51, 53, 55, 56, 57].includes(code)) return CloudDrizzle;
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return CloudRain;
  if ([71, 73, 75, 77, 85, 86].includes(code)) return CloudSnow;
  if ([95, 96, 99].includes(code)) return CloudLightning;
  return Cloud;
};

const conditionText = (code: number, swahili: boolean, isDay: boolean) => {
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
  if (code === 0) return isDay ? (swahili ? 'Anga wazi' : 'Clear sky') : (swahili ? 'Usiku usio na mawingu' : 'Clear night');
  const value = conditions[code] || ['Current conditions', 'Hali ya hewa sasa'];
  return value[swahili ? 1 : 0];
};

export function WeatherWidget(props: WeatherWidgetProps) {
  const available = useFeatureAvailability('farm_weather');
  return available ? <WeatherContent {...props} /> : null;
}

function WeatherContent({ location, town, county, country, language = 'en' }: WeatherWidgetProps) {
  const [weather, setWeather] = useState<WeatherState | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const swahili = language === 'sw';
  const hasLocation = Boolean(weatherSearchInput({ location, town, county, country }));

  useEffect(() => {
    const input = weatherSearchInput({ location, town, county, country });
    if (!input) {
      setWeather(null);
      setLoading(false);
      setFailed(true);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    const loadWeather = async () => {
      try {
        setLoading(true);
        setFailed(false);
        const geoUrl = new URL('https://geocoding-api.open-meteo.com/v1/search');
        geoUrl.search = new URLSearchParams({ name: input.town, count: '50', language: 'en', format: 'json', ...(input.kenya ? { countryCode: 'KE' } : {}) }).toString();
        const geoResponse = await fetch(geoUrl.toString(), { signal: controller.signal });
        if (!geoResponse.ok) throw new Error('Location lookup failed');
        const geoData = await geoResponse.json();
        const place = chooseWeatherPlace(Array.isArray(geoData.results) ? geoData.results : [], input);
        if (!place) throw new Error('Farm location not found');

        const forecastUrl = new URL('https://api.open-meteo.com/v1/forecast');
        forecastUrl.search = new URLSearchParams({
          latitude: String(place.latitude),
          longitude: String(place.longitude),
          current: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,is_day',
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
            isDay: forecast.current.is_day === 1,
            place: [place.name, place.admin1].filter(Boolean).join(', '),
          });
        }
      } catch (error) {
        if (!cancelled && (error as Error).name !== 'AbortError') {
          setFailed(true);
          setWeather(null);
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
  }, [location, town, county, country, swahili]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-white/10 px-2 py-2 text-white/80">
        <RefreshCw className="h-4 w-4 animate-spin" />
        <span className="text-xs">{swahili ? 'Inapakia hali ya hewa…' : 'Loading weather…'}</span>
      </div>
    );
  }

  if (failed || !weather) {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-white/10 px-2 py-2 text-white/75">
        <Cloud className="h-4 w-4" />
        <span className="text-xs">{!hasLocation ? (swahili ? 'Weka mji wa shamba' : 'Set farm town for weather') : (swahili ? 'Hali ya hewa haipatikani' : 'Weather unavailable')}</span>
      </div>
    );
  }

  const Icon = weatherIcon(weather.code, weather.isDay);
  return (
    <div
      className="flex items-center gap-2 rounded-xl bg-white/10 px-2 py-2 text-white shadow-sm backdrop-blur-sm sm:min-w-[13rem] sm:gap-3 sm:px-3 sm:py-2.5"
      title={`${weather.place} · ${conditionText(weather.code, swahili, weather.isDay)}`}
      aria-label={`Weather in ${weather.place}: ${Math.round(weather.temperature)} degrees, ${conditionText(weather.code, swahili, weather.isDay)}`}
    >
      <Icon className="h-7 w-7 shrink-0 text-gold-300" aria-hidden="true" />
      <div className="min-w-0">
        <div className="flex items-baseline gap-1.5">
          <span className="font-display text-2xl font-bold tabular-nums">{Math.round(weather.temperature)}°</span>
          <span className="truncate text-xs font-medium text-white/90">{conditionText(weather.code, swahili, weather.isDay)}</span>
        </div>
        <p className="truncate text-[10px] text-white/65">{weather.place}</p>
        <div className="mt-1 flex items-center gap-3 text-[10px] text-white/75">
          <span className="flex items-center gap-1"><Droplets className="h-3 w-3" />{weather.humidity}%</span>
          {weather.precipitationChance !== null && <span>{swahili ? 'Mvua' : 'Rain'} {weather.precipitationChance}%</span>}
          <span className="flex items-center gap-1"><Wind className="h-3 w-3" />{Math.round(weather.windSpeed)} km/h</span>
        </div>
      </div>
    </div>
  );
}
