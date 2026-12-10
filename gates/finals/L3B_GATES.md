# Gates: L3b — reply-merge quality and request date doubt (Improvement 1 polish)

Scope: four reading gaps found by probing the reply engine on 11 Dec, fixed at the pattern level with regression tests.
Files this leaf may change: src/engine/reply.ts, src/engine/reply-read.ts, src/engine/extract.ts, src/engine/interpret.ts,
src/engine/__tests__/reply.test.ts, src/engine/__tests__/reply-quality.test.ts (new). Nothing else. No git commands.
Never open gates/finals/sets/heldout/ (sealed). Commands run from /home/claude/briefready.

- [ ] G1: "Yes to reviews, no to the newsletter" gives two changes: an answer valued "Reviews" (not "To reviews") bound to the sent reviews question, and an exclusion "Newsletter" bound to the newsletter question. Same for "yes for X", "no for Y".
  CHECK: npx vitest run src/engine/__tests__/reply-quality.test.ts -t "yes to"
  EXPECT: / passed/ and no / failed/
  EVIDENCE: pending

- [ ] G2: "Phase 1: order form. Phase 2: online payments" in a reply: the Phase 1 item is a launch item without the "Phase 1:" label (restates when the request already has it); the Phase 2 item is a 'defers' change with after.phase 'later' valued "Online payments".
  CHECK: npx vitest run src/engine/__tests__/reply-quality.test.ts -t "phase"
  EXPECT: / passed/ and no / failed/
  EVIDENCE: pending

- [ ] G3: a reply that picks one of two request dates by reference resolves the conflict: "go with the event date", "the later date", "the second one" pick the date whose clause names that event or order; "the earlier/first date" the other; the change is 'resolves', quotes the reply and carries the chosen ISO date; an unclear reference ("the other one" with three dates) stays 'unclear'.
  CHECK: npx vitest run src/engine/__tests__/reply-quality.test.ts -t "reference"
  EXPECT: / passed/ and no / failed/
  EVIDENCE: pending

- [ ] G4: the request "We want it live for Diwali on 1 November, though my brother says the launch event is on 15 November so I am not sure which." never confirms a deadline: both dates are quoted by an Unclear deadline finding (conflict or alternative) and the client question asks which date is real. "The launch party is on 9 April" alone (no doubt) keeps its Round 2 reading.
  CHECK: npx vitest run src/engine/__tests__/reply-quality.test.ts -t "not sure which"
  EXPECT: / passed/ and no / failed/
  EVIDENCE: pending

- [ ] G5: no regressions anywhere
  CHECK: npm run verify && node gates/finals/score-replies.mjs gates/finals/sets/dev/set-R.json && node gates/finals/fuzz-merge.mjs --n 10000 --seed 7
  EXPECT: verify exit 0 with /Tests\s+\d+ passed/; set R dev "resolvedRight":14,"wronglyConfirmed":0,"dropped":0,"editsLost":0,"groundingFailures":0; "invariant faults: 0"
  EVIDENCE: pending
