export type NotificationWindow =
  "morning" | "lunch" | "evening" | "custom" | "none";

export interface NotificationPreference {
  timezone: string;
  windowKind: NotificationWindow;
  customLocalTime?: string;
  quietHoursStart: string;
  quietHoursEnd: string;
  notificationsEnabled: boolean;
  consecutiveIgnores: number;
}

export interface LocalNotificationTime {
  localDate: string;
  localTime: string;
  weekday: number;
}

const WINDOW_TIMES: Readonly<
  Record<Exclude<NotificationWindow, "custom" | "none">, string>
> = {
  morning: "08:00",
  lunch: "12:30",
  evening: "19:00",
};

export function localNotificationTime(
  instant: string,
  timezone: string,
): LocalNotificationTime {
  const date = new Date(instant);
  if (!Number.isFinite(date.getTime())) throw new Error("invalid_instant");
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "";
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
    value("weekday"),
  );
  return {
    localDate: `${value("year")}-${value("month")}-${value("day")}`,
    localTime: `${value("hour")}:${value("minute")}`,
    weekday,
  };
}

export function shouldScheduleNotification(
  preference: NotificationPreference,
  instant: string,
  windowMinutes = 15,
): { eligible: boolean; localDate: string } {
  const local = localNotificationTime(instant, preference.timezone);
  if (!preference.notificationsEnabled || preference.windowKind === "none")
    return { eligible: false, localDate: local.localDate };
  if (
    isInsideQuietHours(
      local.localTime,
      preference.quietHoursStart,
      preference.quietHoursEnd,
    )
  )
    return { eligible: false, localDate: local.localDate };
  if (!cadenceAllows(local.localDate, preference.consecutiveIgnores))
    return { eligible: false, localDate: local.localDate };
  const target =
    preference.windowKind === "custom"
      ? preference.customLocalTime
      : WINDOW_TIMES[preference.windowKind];
  if (target === undefined)
    return { eligible: false, localDate: local.localDate };
  const delta = minutes(local.localTime) - minutes(target);
  return {
    eligible: delta >= 0 && delta < windowMinutes,
    localDate: local.localDate,
  };
}

export function isInsideQuietHours(
  localTime: string,
  start: string,
  end: string,
): boolean {
  const current = minutes(localTime);
  const from = minutes(start);
  const until = minutes(end);
  if (from === until) return false;
  return from < until
    ? current >= from && current < until
    : current >= from || current < until;
}

/** Three ignores means every other day; six means weekly. Never escalates. */
export function cadenceAllows(
  localDate: string,
  consecutiveIgnores: number,
): boolean {
  const ordinal = Math.floor(Date.parse(`${localDate}T00:00:00Z`) / 86_400_000);
  if (consecutiveIgnores >= 6) return ordinal % 7 === 0;
  if (consecutiveIgnores >= 3) return ordinal % 2 === 0;
  return true;
}

function minutes(value: string): number {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/u.test(value))
    throw new Error("invalid_local_time");
  const [hour = "0", minute = "0"] = value.split(":");
  return Number(hour) * 60 + Number(minute);
}

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: { missionId: string; deepLink: string };
}

export interface PushResult {
  token: string;
  status: "sent" | "invalid" | "failed";
  errorCode?: string;
}

export interface PushPort {
  send(messages: readonly PushMessage[]): Promise<PushResult[]>;
}

export class ExpoPushPort implements PushPort {
  constructor(
    private readonly endpoint = "https://exp.host/--/api/v2/push/send",
    private readonly fetchImpl: typeof fetch = globalThis.fetch,
  ) {}

  async send(messages: readonly PushMessage[]): Promise<PushResult[]> {
    if (messages.length === 0) return [];
    const response = await this.fetchImpl(this.endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(messages),
    });
    if (!response.ok) throw new Error(`expo_push_failed:${response.status}`);
    const payload = (await response.json()) as {
      data?: Array<{ status?: string; details?: { error?: string } }>;
    };
    return messages.map((message, index) => {
      const ticket = payload.data?.[index];
      const code = ticket?.details?.error;
      if (code === "DeviceNotRegistered")
        return { token: message.to, status: "invalid", errorCode: code };
      if (ticket?.status === "ok") return { token: message.to, status: "sent" };
      return {
        token: message.to,
        status: "failed",
        ...(code === undefined ? {} : { errorCode: code }),
      };
    });
  }
}

export class FakePushPort implements PushPort {
  readonly messages: PushMessage[] = [];
  invalidTokens = new Set<string>();
  async send(messages: readonly PushMessage[]): Promise<PushResult[]> {
    this.messages.push(...messages);
    return messages.map((message) =>
      this.invalidTokens.has(message.to)
        ? {
            token: message.to,
            status: "invalid",
            errorCode: "DeviceNotRegistered",
          }
        : { token: message.to, status: "sent" },
    );
  }
}
