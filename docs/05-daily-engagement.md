# Daily Engagement & Proactive Learning v1

## 1. Product goal

Learners are often inconsistent not because they reject learning, but because starting requires effort. The app should reduce that activation energy every day.

The behavior goal is not “open the app.” It is:

> **start a useful speaking activity with as little friction as possible.**

## 2. Daily greeting

When the user opens the app for the first time that day, Today should greet them and surface exactly one primary recommended action.

Example:

```text
早上好 👋
今天不用学很久。

6 分钟：给医生打电话改预约
昨天你已经会用 verschieben，今天试着不看提示。

[开始说]
```

## 3. Daily notification

After opt-in, send one proactive learning notification in the user-selected window.

Recommended onboarding choices:
- Morning
- Lunch
- Evening
- Custom time
- No daily reminder

Users can later choose specific days or reduce frequency.

## 4. Notification selection logic

The notification should match the Daily Mission, not be generic.

Inputs:
- time available/default session length;
- learner goal;
- due review target;
- recent Scenario history;
- last session outcome;
- inactivity duration;
- preferred domain.

Examples:

- “8 分钟：今天练一次和同事聊周末。”
- “`weil` 语序昨天已经进步了。今天用它回答 3 个问题？”
- “今天只说 5 分钟：练一次电话里请对方重复。”

## 5. Frequency adaptation

- If user engages: maintain chosen cadence.
- If notifications are ignored repeatedly: reduce or ask whether to change the time.
- If user is inactive for several days: use an easier “restart” mission, not accumulated backlog.
- Never send multiple motivational nudges in one day by default.

## 6. Quiet and respectful design

Rules:
- respect system notification permission;
- support quiet hours;
- no shame language;
- no fake urgency;
- no fear of losing progress;
- easy snooze / change time / turn off.

## 7. Streaks

A streak may be a lightweight secondary signal, but the product should emphasize learning continuity, not punishment.

Better concepts:
- “3 speaking days this week”
- weekly speaking goal
- “you returned to this skill 4 times”

Avoid making one missed day feel like losing everything.

## 8. Daily Mission duration

Default: 5–10 minutes.

A mission can be shorter when motivation is low:
- 2-minute spoken review;
- 3-turn micro roleplay;
- repeat one prior correction in a new context.

The app should make “do something small” easy.

## 9. Technical behavior

Daily mission generation can run:
- at first app open of the day; and/or
- in advance via scheduled job before notification time.

Persist a `DailyMission` so the push notification and Today screen refer to the same activity.

## 10. Metrics

- notification delivery/open;
- notification → speaking-start conversion;
- Daily Mission start/completion;
- speaking minutes from proactive entry;
- opt-out rate;
- reminder time changes;
- reactivation after inactivity.

Optimize for useful practice, not click-through alone.
