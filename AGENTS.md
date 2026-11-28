<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# No guessing

All design authority belongs to the human. **Never guess a design or implementation decision.** If anything is ambiguous — naming, behavior, data shapes, UX, defaults, scope boundaries, prompt wording — STOP and ask with the ask-user-question tool before proceeding. If you are "a little unsure," you are unsure: ask. A wrong guess is far more expensive than a question. Ask early, ask specific, one question per call.

Concretely: first investigate and plan rigorously (asking the user design questions along the way), get the plan approved by the user, and only then implement. Implementation should be mechanical execution of an approved plan — not interpretation.

# Busy-state affordances must not collapse

Any surface that can start a turn must keep a reachable **stop** control for as long
as that turn runs, and that control must not disappear or morph into something else
when the user types.

Why this rule exists (2026-11-28): `enterOrganizeAction` and `enterReviewMarginAction`
return `"send"` whenever `busy && canSend`, so as soon as a draft had any text the
stop button became 发送 and the learner could no longer abort the turn. Organize
stage 2 rendered no stop at all. Fixed by giving the organize stage ribbon
(`organize-stop-btn`) and the review margin header (`review-margin-stop-header`) a
stop that depends only on `busy` plus an `onStop` handler.

Rules for new workbenches (hands-on included):

1. Put the stop where the stage is — a ribbon or header — not inside a button that
   doubles as send.
2. Gate it on `busy` only, never on "is the input empty".
3. If a component declares an `onStop` prop, it must render it. A declared-but-unused
   `onStop` is a bug, not a placeholder (this is exactly how stage 2 shipped with no
   way to abort).

