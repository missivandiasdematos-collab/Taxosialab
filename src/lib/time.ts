export interface TimeZoneOption {
  id: string;
  label: string;
}

export const TIMEZONES: TimeZoneOption[] = [
  { id: "America/Sao_Paulo", label: "Brasília · GMT−3" },
  { id: "America/Belem", label: "Belém · GMT−3" },
  { id: "America/Manaus", label: "Manaus · GMT−4" },
  { id: "America/Rio_Branco", label: "Rio Branco · GMT−5" },
  { id: "UTC", label: "UTC" },
];

export function formatClock(date: Date, timeZone: string, use24h: boolean): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: !use24h,
    }).format(date);
  } catch {
    return date.toLocaleTimeString("pt-BR");
  }
}

export function formatDate(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone,
      weekday: "long",
      day: "2-digit",
      month: "long",
    }).format(date);
  } catch {
    return date.toLocaleDateString("pt-BR");
  }
}

export function timezoneOffsetLabel(timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("pt-BR", {
      timeZone,
      timeZoneName: "shortOffset",
    }).formatToParts(new Date());
    return parts.find((p) => p.type === "timeZoneName")?.value ?? timeZone;
  } catch {
    return timeZone;
  }
}

export function formatHistoryTime(timestamp: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone,
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleString("pt-BR");
  }
}
