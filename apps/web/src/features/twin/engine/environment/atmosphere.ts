export type WeatherKind = "SUN" | "RAIN" | "FOG";

export interface AtmosphereState {
  hour: number; // 0..24 simulated clock hour
  weather: WeatherKind;
  sunPosition: [number, number, number];
  sunIntensity: number;
  sunColor: string;
  ambientIntensity: number;
  skyColor: string;
  fogNear: number;
  fogFar: number;
  isNight: boolean;
  kpiNote: string;
}

/**
 * Deterministic Day/Night + illustrative weather lighting model (WORLD-04, Wave 3D-16).
 * Explicitly separates visual atmosphere from operational KPIs unless a scenario rule declares impact.
 */
export function computeAtmosphere(
  hourRaw: number,
  weather: WeatherKind,
): AtmosphereState {
  const hour = ((hourRaw % 24) + 24) % 24;
  // Sun arc: rises at 6h, peaks at 12h, sets at 18h
  const solarAngle = ((hour - 6) / 12) * Math.PI;
  const elevation = Math.sin(solarAngle);
  const isNight = elevation <= 0;

  const sunX = Math.cos(solarAngle) * 140;
  const sunY = Math.max(12, Math.abs(elevation) * 120);
  const sunZ = 70;

  const weatherAtten = weather === "SUN" ? 1 : weather === "FOG" ? 0.62 : 0.55;
  const sunIntensity = isNight
    ? 0.28 * weatherAtten
    : (0.45 + 0.95 * elevation) * weatherAtten;

  const ambientIntensity = isNight ? 0.32 : weather === "SUN" ? 0.62 : 0.48;

  const sunColor = isNight
    ? "#7fa8d8"
    : hour < 8 || hour > 16.5
      ? "#ffb878"
      : "#fff7ea";

  const skyColor = isNight
    ? "#09131f"
    : weather === "FOG"
      ? "#243544"
      : weather === "RAIN"
        ? "#182838"
        : "#122436";

  const fogNear = weather === "FOG" ? 28 : weather === "RAIN" ? 55 : 140;
  const fogFar = weather === "FOG" ? 130 : weather === "RAIN" ? 240 : 480;

  return {
    hour,
    weather,
    sunPosition: [sunX, sunY, sunZ],
    sunIntensity: Number(sunIntensity.toFixed(2)),
    sunColor,
    ambientIntensity: Number(ambientIntensity.toFixed(2)),
    skyColor,
    fogNear,
    fogFar,
    isNight,
    kpiNote:
      "Atmosfera/clima puramente ilustrativos; não alteram KPIs nem capacidades operacionais salvo regra explícita de cenário.",
  };
}
