# Privacy & Trust Principles v1

## 1. Core rule

Phase 1 is a German learning product. Persistent memory should be proportional to that purpose.

> **Remember learning behavior; do not silently build a life dossier.**

## 2. Data classes

### Account/configuration
Email/auth identity, locale, settings, subscription.

### Learning data
Skill state, errors, vocabulary, goals, progress, Scenario history, feedback.

### Conversation source data
Audio, transcript, messages. This may incidentally contain private information and therefore needs stricter retention/handling.

Default raw-audio policy: automatically delete learner audio on the next calendar day. Users may select an available shorter or longer period; longer retention is never silently enabled. Transcript and derived learning evidence are separate data classes and must be described separately.

### Operational data
Latency, provider errors, prompt/model version, anonymized analytics where possible.

## 3. Memory policy

Allowed learning-memory examples:
- “Learner often misplaces the verb after `weil`.”
- “Learner prefers Chinese grammar explanations.”
- “Learner is practicing workplace German.”

Do not automatically store:
- spouse’s health;
- exact address;
- employer confidential information;
- bank/account numbers;
- identity-document numbers;
- arbitrary family facts.

Even if such data appears in a roleplay transcript, it is not learner memory.

## 4. User control

Provide:
- notification opt-in/out;
- learning profile visibility;
- clear/reset learning history;
- account deletion;
- audio/privacy settings where applicable.
- the current raw-audio retention setting and what it does not delete;

Before public launch, define exact retention periods and legal/privacy documentation appropriate for the markets served.

Deletion must include primary object storage and documented temporary derivatives/caches. Maintain an operational deletion audit without retaining the deleted audio itself. Provider-side processing/retention must be disclosed and verified separately.

## 5. Model/provider handling

- minimize data sent to models;
- send only context required for current task;
- never include unrelated past conversations by default;
- use provider settings/contracts appropriate to product privacy requirements;
- do not log raw sensitive content unless necessary and protected.

## 6. Children are out of scope

Future child-learning products require a separate privacy/safety design, parental controls, age-appropriate interactions, and potentially different legal obligations. Do not assume Phase-1 policy is sufficient.
