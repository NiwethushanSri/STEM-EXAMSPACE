/**
 * Winter snow across the website. It switches itself off at midnight UK time at the end of 5 January 2027, so nothing
 * has to be redeployed to stop it. In January the UK is on GMT, so that midnight is 00:00 UTC on 6 January.
 */
export const SNOW_ENDS_AT = Date.UTC(2027, 0, 6, 0, 0, 0);

export function isSnowSeason(now: Date): boolean {
  return now.getTime() < SNOW_ENDS_AT;
}

/** The marking screens stay clear: markers need a still page under the pen. */
const NO_SNOW = ["/marking", "/corrector"];

export function snowAllowedOn(pathname: string): boolean {
  return !NO_SNOW.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Fewer flakes on small screens, capped so slower phones and tablets keep up and the page stays readable. */
export function flakeCount(width: number, height: number): number {
  return Math.max(14, Math.min(70, Math.round((width * height) / 20000)));
}

/** How wide a snowflake is on screen, in pixels. */
export const FLAKE_MIN = 7;
export const FLAKE_MAX = 30;

/** Turns a random number from 0 to 1 into a flake size. Small, far-away flakes are common and big, near ones are rare. */
export function flakeSize(random: number): number {
  return FLAKE_MIN + (FLAKE_MAX - FLAKE_MIN) * random ** 1.8;
}
