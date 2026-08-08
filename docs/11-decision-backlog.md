# Decision Backlog

These decisions should be resolved before or during implementation. None should block the current design baseline; recommended defaults are included.

## 1. Brand name
Status: temporary decision.  
Decision: use **vmate** as the working product name; keep code/repo name `ai-tutor` until naming, trademark, domain, and app-store checks are completed.

## 2. Exact first learner band
Status: decided for launch.  
Decision: optimize first for **B1 → B2**. Avoid A0-heavy curriculum in MVP; adjacent-level support must not dilute this wedge.

## 3. First scenario wedge
Status: decided at family level.  
Decision: landlord, doctor, Bürgeramt/Ausländerbehörde, telephone appointments, work meetings, restaurant, DHL/parcels, car repair, Kita/school, and supermarket. Implement 5–8 representative definitions in the first vertical slice and cover all ten families by public MVP.

## 4. Voice interaction mode
Status: implementation validation required.  
Decision: Realtime Voice is the target product experience; preserve push-to-talk as the reliability fallback and benchmark before launch.

## 5. Pronunciation scope
Status: decided for MVP.  
Decision: ship preliminary pronunciation/comprehensibility feedback. Give specific sound, stress, or prosody guidance only when it can be localized reliably; otherwise avoid false precision.

## 6. Feedback score UI
Status: open.  
Recommendation: avoid exact 0–100 scores at launch; use evidence-based bands and trends.

## 7. Daily reminder default
Status: open.  
Recommendation: ask during onboarding for preferred window and permission. One notification/day maximum by default.

## 8. Subscription limits
Status: open.  
Recommendation: validate voice cost and retention before fixing minute caps/pricing.

## 9. Raw audio retention
Status: default decided; settings range remains to implement.  
Decision: delete raw learner audio on the next calendar day by default and expose a user retention setting. Derived learning evidence does not require permanent raw audio; provider-side retention must be verified separately.

## 10. CEFR claims
Status: open.  
Recommendation: say “estimated” / “CEFR-aligned practice”; do not market as official certification.

## 11. Scenario content authoring workflow
Status: open.  
Recommendation: versioned JSON/YAML/DB definitions with review workflow, not prompts scattered through application code.

## 12. Provider selection
Status: initial baseline decided; production choice remains benchmark-gated.  
Decision: start with the OpenAI API behind adapters (the product term “ChatGPT” must not be used as the backend API identifier). Preserve substitution with Qwen or other providers. For a free/open-source speech baseline, benchmark faster-whisper for German STT and Piper for German TTS; compare against managed realtime on quality, latency, interruption handling, infrastructure cost, licensing, and data handling.
