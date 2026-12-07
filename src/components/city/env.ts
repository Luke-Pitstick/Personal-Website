import { austinSun } from '../../lib/sun.js';

export type Rgb = [number, number, number];
export type Weather = 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'storm' | 'snow';
export type TimeName = 'dawn' | 'sunrise' | 'day' | 'sunset' | 'dusk' | 'night';

/** Everything about the moment that changes how the city looks. */
export interface Env {
  /** Sun altitude and hour angle, in degrees. */
  alt: number;
  ha: number;
  weather: Weather;
  /** Share of the sky covered by cloud, 0 to 1. */
  cover: number;
  skyTop: Rgb;
  skyHorizon: Rgb;
  /** Colour of the light falling on the city; every surface is multiplied by it. */
  ambient: Rgb;
  /** How far the city's own lights are on: windows, lamps, signs, headlights. */
  lights: number;
  /** How much of the stars shows through. */
  stars: number;
  wet: boolean;
  /** Changes only when the scene needs repainting. */
  key: string;
}

export const WEATHERS: Weather[] = ['clear', 'partly', 'cloudy', 'fog', 'drizzle', 'rain', 'storm', 'snow'];

/** Sun positions for previewing a time of day with ?time=. */
export const TIMES: Record<TimeName, { alt: number; ha: number }> = {
  dawn: { alt: -7, ha: -100 },
  sunrise: { alt: 2, ha: -86 },
  day: { alt: 55, ha: -12 },
  sunset: { alt: 2, ha: 86 },
  dusk: { alt: -7, ha: 100 },
  night: { alt: -40, ha: 160 },
};

export const sunNow = () => austinSun(new Date()) as { alt: number; ha: number };

/** The sun is up, as far as choosing a light or dark page goes. */
export const isDaylight = (alt: number) => alt > -1;

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const scale = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
const round = (c: Rgb): Rgb => [Math.round(c[0]), Math.round(c[1]), Math.round(c[2])];

// Sky and light by sun altitude: zenith colour, horizon colour, and the light on the city.
const STOPS: [alt: number, top: Rgb, horizon: Rgb, ambient: Rgb][] = [
  [-18, [9, 11, 24], [20, 24, 44], [0.3, 0.32, 0.46]],
  [-8, [22, 26, 58], [92, 64, 96], [0.4, 0.38, 0.56]],
  [-2, [48, 58, 112], [226, 120, 90], [0.62, 0.5, 0.56]],
  [3, [84, 116, 184], [250, 170, 110], [0.92, 0.74, 0.62]],
  [10, [100, 150, 214], [236, 214, 180], [1, 0.92, 0.84]],
  [22, [92, 158, 228], [190, 222, 246], [1, 1, 1]],
];

// How far each kind of weather greys the sky and the light, and how much it darkens them.
const GREY: Record<Weather, [grey: number, dark: number, cover: number]> = {
  clear: [0, 1, 0.06],
  partly: [0.12, 1, 0.4],
  cloudy: [0.72, 0.9, 0.95],
  fog: [0.8, 1, 0.7],
  drizzle: [0.78, 0.85, 0.95],
  rain: [0.86, 0.74, 1],
  storm: [0.93, 0.5, 1],
  snow: [0.82, 0.96, 1],
};

export function makeEnv(alt: number, ha: number, weather: Weather, cover?: number): Env {
  const a = clamp(alt, STOPS[0][0], STOPS[STOPS.length - 1][0]);
  let i = 0;
  while (i < STOPS.length - 2 && a > STOPS[i + 1][0]) i++;
  const k = (a - STOPS[i][0]) / (STOPS[i + 1][0] - STOPS[i][0]);
  let top = mix(STOPS[i][1], STOPS[i + 1][1], k);
  let horizon = mix(STOPS[i][2], STOPS[i + 1][2], k);
  let ambient = mix(STOPS[i][3], STOPS[i + 1][3], k);
  // Mornings run pinker than evenings.
  if (ha < 0 && alt < 10) horizon = mix(horizon, [244, 170, 190], 0.35 * clamp((alt + 12) / 12, 0, 1));

  const [grey, dark, defaultCover] = GREY[weather];
  const desaturate = (c: Rgb, amount: number): Rgb => {
    const lum = (c[0] + c[1] + c[2]) / 3;
    return mix(c, [lum * 0.95, lum * 0.98, lum * 1.05], amount);
  };
  top = scale(desaturate(top, grey), dark);
  horizon = scale(desaturate(horizon, grey), dark);
  if (weather === 'fog' || weather === 'snow') {
    // Fog and snow glow: the whole sky lifts toward a pale grey of the same brightness as the light.
    const pale = scale([214, 218, 224], (ambient[0] + ambient[1] + ambient[2]) / 3);
    top = mix(top, pale, 0.6);
    horizon = mix(horizon, pale, 0.75);
  }
  ambient = scale(desaturate(ambient, grey * 0.8), 0.55 + 0.45 * dark);

  let lights = clamp((4 - alt) / 8, 0, 1);
  if (weather === 'storm') lights = Math.max(lights, 0.65);
  else if (weather === 'rain' || weather === 'fog') lights = Math.max(lights, 0.35);

  const shownCover = weather === 'clear' || weather === 'partly' ? clamp(cover ?? defaultCover, 0, 0.7) : defaultCover;
  const altKey = Math.round(a * 2) / 2;
  return {
    alt,
    ha,
    weather,
    cover: shownCover,
    skyTop: round(top),
    skyHorizon: round(horizon),
    ambient,
    lights,
    stars: clamp((-4 - alt) / 8, 0, 1) * (1 - grey),
    wet: weather === 'drizzle' || weather === 'rain' || weather === 'storm',
    key: `${altKey}|${ha < 0 ? 'am' : 'pm'}|${weather}|${Math.round(shownCover * 10)}`,
  };
}

/** WMO weather codes, as Open-Meteo reports them. */
export function weatherFromCode(code: number, cover: number): Weather {
  if (code >= 95) return 'storm';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if (code >= 51 && code <= 57) return 'drizzle';
  if (code === 45 || code === 48) return 'fog';
  if (code === 3 || cover > 0.8) return 'cloudy';
  if (code === 2 || cover > 0.25) return 'partly';
  return 'clear';
}

/** Current conditions in downtown Austin, from Open-Meteo (free, no key). Resolves to null if it can't be reached. */
export async function fetchAustinWeather(): Promise<{ weather: Weather; cover: number } | null> {
  try {
    const res = await fetch(
      'https://api.open-meteo.com/v1/forecast?latitude=30.2672&longitude=-97.7431&current=weather_code,cloud_cover',
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) return null;
    const current = (await res.json())?.current;
    if (typeof current?.weather_code !== 'number') return null;
    const cover = clamp((current.cloud_cover ?? 0) / 100, 0, 1);
    return { weather: weatherFromCode(current.weather_code, cover), cover };
  } catch {
    return null;
  }
}
