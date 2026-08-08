# Mobile app implementation notes

Recommended app shell:

```text
Today
Practice
Review
Progress
```

The first implementation should be a vertical slice, not a full navigation clone.

## First screens

1. Onboarding goal/level/reminder window
2. Baseline speaking
3. Today with Daily Mission
4. Scenario briefing
5. Voice roleplay
6. Feedback
7. Spoken retry
8. Review
9. Progress summary

## Voice session UI principles

- Make microphone state unmistakable.
- Show AI role/persona and current task.
- Optional captions/transcript should not steal attention from speaking.
- Provide a visible hint button with progressive hint levels.
- Allow pause/exit without pretending the session completed.
- Feedback screen should lead directly to spoken retry.
