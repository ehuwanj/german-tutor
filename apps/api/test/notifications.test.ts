import { describe, expect, it } from "vitest";
import {
  FakePushPort,
  isInsideQuietHours,
  localNotificationTime,
  shouldScheduleNotification,
} from "../src/notifications.js";

const preference = {
  timezone: "Europe/Berlin",
  windowKind: "morning" as const,
  quietHoursStart: "22:00",
  quietHoursEnd: "07:00",
  notificationsEnabled: true,
  consecutiveIgnores: 0,
};

describe("notification scheduling", () => {
  it("uses IANA timezone rules across Berlin DST boundaries", () => {
    expect(
      localNotificationTime("2026-03-29T06:00:00Z", "Europe/Berlin"),
    ).toMatchObject({
      localDate: "2026-03-29",
      localTime: "08:00",
    });
    expect(
      localNotificationTime("2026-10-25T07:00:00Z", "Europe/Berlin"),
    ).toMatchObject({
      localDate: "2026-10-25",
      localTime: "08:00",
    });
  });

  it("supports Shanghai and UTC+13 without offset arithmetic", () => {
    expect(
      localNotificationTime("2026-08-16T00:00:00Z", "Asia/Shanghai").localTime,
    ).toBe("08:00");
    expect(
      localNotificationTime("2026-08-15T19:00:00Z", "Pacific/Apia").localTime,
    ).toBe("08:00");
  });

  it("handles wrapped quiet hours and opt-out", () => {
    expect(isInsideQuietHours("23:00", "22:00", "08:00")).toBe(true);
    expect(isInsideQuietHours("07:59", "22:00", "08:00")).toBe(true);
    expect(isInsideQuietHours("12:00", "22:00", "08:00")).toBe(false);
    expect(
      shouldScheduleNotification(
        { ...preference, windowKind: "none" },
        "2026-08-16T06:00:00Z",
      ).eligible,
    ).toBe(false);
  });

  it("matches only the configured fifteen-minute local window", () => {
    expect(
      shouldScheduleNotification(preference, "2026-08-16T06:00:00Z").eligible,
    ).toBe(true);
    expect(
      shouldScheduleNotification(preference, "2026-08-16T06:14:59Z").eligible,
    ).toBe(true);
    expect(
      shouldScheduleNotification(preference, "2026-08-16T06:15:00Z").eligible,
    ).toBe(false);
  });

  it("reduces cadence after repeated ignores", () => {
    const results = Array.from(
      { length: 14 },
      (_, offset) =>
        shouldScheduleNotification(
          { ...preference, consecutiveIgnores: 6 },
          new Date(Date.UTC(2026, 7, 1 + offset, 6)).toISOString(),
        ).eligible,
    );
    expect(results.filter(Boolean)).toHaveLength(2);
  });

  it("fake push invalidates devices without requiring Expo", async () => {
    const push = new FakePushPort();
    push.invalidTokens.add("dead");
    const results = await push.send([
      {
        to: "live",
        title: "Heute",
        body: "5 Minuten sprechen?",
        data: { missionId: "m1", deepLink: "germantutor://missions/m1" },
      },
      {
        to: "dead",
        title: "Heute",
        body: "5 Minuten sprechen?",
        data: { missionId: "m1", deepLink: "germantutor://missions/m1" },
      },
    ]);
    expect(results.map((x) => x.status)).toEqual(["sent", "invalid"]);
  });
});
