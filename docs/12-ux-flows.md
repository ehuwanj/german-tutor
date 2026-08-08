# UX Flows & Interaction Spec v1

## 1. UX objective

The app should make the next spoken action obvious. Every major screen should answer one of three questions:

1. What should I practice now?
2. What do I need to say next?
3. What did I learn and what should I retry?

## 2. Onboarding flow

```text
Welcome
→ Goal
→ Approximate level
→ Correction preference
→ Daily learning window + notification permission
→ 2–4 min baseline speaking
→ Initial learner summary
→ First recommended Scenario
```

Do not require account-profile completeness before first speaking.

Raw-audio retention is not a blocking onboarding step. Show the default (“次日自动删除原始语音”) near the first recording consent, with a link to change it in Privacy settings.

## 3. Today screen

### Required elements

- localized greeting;
- one primary Daily Mission card;
- mission duration;
- “Why this?” explanation;
- one primary CTA: Start speaking;
- optional quick review;
- current weekly speaking progress.

### Empty/new user

If no learning evidence exists, recommend a high-success starter Scenario based on onboarding goal.

### Returning after inactivity

Do not show accumulated overdue work. Show a short familiar restart mission.

## 4. Scenario briefing

Keep to one screen:

- context/setting;
- learner role;
- AI role;
- task objective;
- estimated time;
- 0–3 optional useful phrases;
- Start button.

Example:

```text
Wohnungsbesichtigung · B1 · 8 min

你：来看房的租客
AI：房东

任务
✓ 问清 Warmmiete / Nebenkosten
✓ 问什么时候可以入住
✓ 表达你对房子感兴趣

[开始说]
```

## 5. Voice roleplay screen

### Persistent UI

- Scenario title/goal compactly visible;
- AI role/persona;
- microphone state;
- end/pause control;
- hint control;
- optional captions toggle.

### Voice states

```text
READY
LISTENING
PROCESSING
AI_SPEAKING
INTERRUPTED/RETRY
ERROR
```

The user must always know whether the app is listening.

### Push-to-talk MVP

Primary control may be hold-to-talk or tap start/stop. Show recording duration and clear send/cancel behavior.

### Realtime later

If natural turn-taking is enabled, preserve an explicit mute/pause control and visual turn indicator.

## 6. Hint interaction

Tap Hint:

1. first tap → keyword;
2. second tap → sentence frame;
3. third tap → full suggestion.

Each level is recorded as learning evidence.

## 7. Roleplay completion

When objective is met and minimum speaking turns reached, AI can naturally close the scene. User may also end manually.

If too little speaking occurred, do not pretend the Scenario is fully completed; offer “Continue 2 more turns” or save as incomplete.

## 8. Feedback screen

Order matters:

1. task result;
2. one positive evidence-based observation;
3. top 1–3 improvements;
4. natural phrase upgrade;
5. spoken retry CTA.

Example:

```text
任务完成 ✓
你成功问清了房租和入住时间。

重点 1 · sich interessieren für
你说：Ich interessiere diese Wohnung.
更好：Ich interessiere mich für diese Wohnung.

[听一遍] [为什么？]

现在再说一次：
“告诉房东你对房子感兴趣，并问下一步是什么。”

[开始说]
```

## 9. Spoken retry

Retry should be context-based, not parroting-only.

Bad:
- “Repeat exactly: Ich interessiere mich für die Wohnung.”

Better:
- “房东问你对房子感觉怎么样。用刚才的表达回答，并再问一个问题。”

After successful retry, show a small confirmation and continue to summary.

## 10. Review screen

Default queue shows a small number due today, not an intimidating backlog.

A review set can mix:
- recall;
- correction;
- listening response;
- spoken production.

End with 1–2 minute mini-speaking reuse when possible.

## 11. Progress screen

Sections:
- this week: speaking minutes + speaking days;
- improving skills;
- recurring focus areas;
- active expressions newly produced;
- scenario-domain competence;
- estimated CEFR-aligned trend with uncertainty.

## 12. Notification deep-link flow

```text
Push: “6 分钟：今天练一次电话改预约。”
→ tap
→ app opens directly to Daily Mission briefing
→ Start speaking
```

Avoid landing the user on a generic home screen after a specific notification.

## 13. Error states

### STT failed
Offer immediate retry; do not mark as learner failure.

### AI response failed
Keep recorded learner utterance and retry server response where safe.

### Network loss
Save session state locally; allow resume where feasible.

### User exits
Ask whether to save as incomplete only when meaningful progress exists; avoid repeated modal friction.

## 14. Accessibility

- captions/transcript toggle;
- replay AI audio;
- adjustable speech rate if supported;
- text fallback for accessibility, clearly labeled as non-speaking practice evidence;
- sufficient visual feedback for microphone state.

## 15. Privacy settings

Show raw-audio retention separately from transcript and learning-history controls:

- current retention choice, defaulting to deletion on the next calendar day;
- plain-language explanation of what is deleted and what remains;
- available shorter/longer choices, with explicit confirmation for longer retention;
- direct actions for deleting existing eligible raw audio and for resetting learning history.

Do not imply that deleting audio also deletes progress, or that deleting progress necessarily deletes account data.
