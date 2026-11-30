// Which community a phone belongs to, shared by every push sender so community
// notices, meetings and birthdays all follow the same rule.

export const COMMUNITIES = ["Europa", "Estados Unidos", "República Dominicana"];

// IANA time zones of the United States (incl. Hawaii, Alaska and Puerto Rico).
const US_ZONES = /^(US\/|America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Juneau|Sitka|Yakutat|Nome|Metlakatla|Adak|Boise|Detroit|Indiana\/|Kentucky\/|North_Dakota\/|Menominee|Puerto_Rico)|Pacific\/Honolulu)/;

export function communityFromTimeZone(tz?: string | null): string | null {
  const zone = String(tz || "");
  if (zone === "America/Santo_Domingo") return "República Dominicana";
  if (/^Europe\//.test(zone) || /^Atlantic\/(Canary|Madeira|Azores)$/.test(zone)) return "Europa";
  if (US_ZONES.test(zone)) return "Estados Unidos";
  return null;
}

/** The community chosen in the app (Más → Mi comunidad); if none, inferred from the phone's time zone. */
export function deviceCommunity(device: { comunidad?: string | null; zona_horaria?: string | null }): string | null {
  return device.comunidad || communityFromTimeZone(device.zona_horaria);
}

/**
 * Whether something for `target` (null = every community) should reach this phone.
 * A phone whose community is unknown only gets what is meant for everyone.
 */
export function reachesDevice(target: string | null | undefined, device: { comunidad?: string | null; zona_horaria?: string | null }) {
  return !target || deviceCommunity(device) === target;
}
