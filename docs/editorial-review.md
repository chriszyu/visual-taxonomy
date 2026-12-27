# Which saves belong in the storytelling library?

Proposed rubric v1 for #47. Owner approval starts the calibration in #50. The bulk audit in #57 needs a separate calibration decision. Keep individual reviews private.

## Review one save

1. Preserve the source ID, raw tags and existing assignments. Inspect the actual work before consulting old labels. Record exactly what you saw, including frame, slide, time range or viewport. Describe subject and medium separately. A caption may suggest a question to check.
2. Write one observation and one interpretation. For example, “The only red square sits at lower right. It draws the eye to the exit.” Name a change that would weaken the effect. Ask whether another designer could repeat the decision in a different subject.
3. Choose a relevance class below. Record quality and confidence separately. Only after the evidence and quality checks pass should a reviewer look for a move in the [canonical taxonomy](../data/taxonomy.json). Check its trigger and avoid conditions. Leave the mapping pending when several explanations fit equally well.
4. Append a decision to the private ledger. Keep all source records recoverable, including duplicates. Editorial acceptance and permission to share are independent.

| Class | Evidence | Reversible action |
| --- | --- | --- |
| A · Storytelling | A visible choice plausibly changes what viewers notice, anticipate, understand or feel. The reviewer can explain how to reuse it. | Queue for move review if qualified |
| B · Craft | An identifiable treatment worth studying, with no clear viewer effect yet | Keep in inspiration |
| C · Utility | Value comes from instructions, a tool, article or resource | Keep in read-later |
| D · Personal | The main evidenced interest is a subject, memory or fandom | Keep in personal |
| E · Duplicate or off-topic | Verified same work and version, or an explicit reason it falls outside the collection | Link to the retained record or set aside with reason |
| U · Insufficient evidence | Missing, blocked, unreadable or incomplete media prevents the judgment | Hold for a specific missing view |

Check exact duplicates first. Distinct crops, edits and sequences can teach different things. Inspect enough material to support any other disposition. If the work is unavailable use U. If several interests overlap, prefer a demonstrated A mechanism, then specific B craft, then the evidenced use. Escalate ambiguous personal intent rather than guessing it from the subject.

## Evidence and quality

A cover supports a claim about that cover. A still supports composition, color or lighting within the frame. A sequence claim requires the relevant frames in order. Timing needs playback with timestamps, and an interaction claim needs the input and the resulting screen state. A website screenshot alone cannot establish scroll behavior. For partial material, record a supported static claim separately from a deferred motion claim.

Score each dimension from 0 to 2 using these anchors. Scores describe usefulness as a teaching example. Taste, production budget and popularity carry no points.

| Dimension | 0 | 1 | 2 |
| --- | --- | --- | --- |
| Visibility | Key evidence missing | Inspectable with effort | Clearly visible at review size |
| Specificity | Only a subject or adjective | A particular choice can be located | Its relationship to surrounding elements or events is clear |
| Transfer | No repeatable takeaway | A plausible reuse case | A concrete use and a condition where it would fail |

**Proposed threshold.** Class A, at least 5/6, every dimension at least 1, sufficient evidence for the claim and high confidence. High means the observation directly supports the proposed effect and a plausible alternative was considered. Medium means two explanations compete. Low means the reviewer is relying on inference or incomplete material. Hold borderline A cases for review. Even a 6/6 craft example needs a demonstrated storytelling mechanism to enter A. During calibration all proposed tags stay in the ledger.

## Synthetic checks

These constructed examples can be reviewed without acquiring third-party media.

| Example | Expected decision |
| --- | --- |
| ⬜⬜⬜⬜🟥 compared with 🟥🟥🟥🟥🟥 | A for the first strip. The single red square isolates the last position. Repeating red removes that cue. Use to direct attention to one endpoint, avoid when all options need equal weight. Visibility 2, specificity 2, transfer 2, high confidence. Candidate move `chromatic-anchor`. |
| 🟦🟪🟦🟪🟦 with a caption claiming a timed reveal | B for the alternating palette if saved for craft. U for the reveal until playback shows what changed and when. |
| A fictional fan portrait with a single lit eye against a shadowed face | A if inspection shows lighting directing attention to the gaze. B if the only identifiable lesson is brushwork. D if the reviewer confirms only an interest in the character. A text description alone leaves the actual portrait U. |
| A bookmarked keyboard shortcut guide retained for its instructions | C after inspecting the guide. |
| A second identical copy of the first strip | E with a pointer to the first record. Keep both IDs. |

## Private ledger

Use append-only JSON Lines outside Git and the served directory. Each event represents one independent judgment on one claim. These are review fields, separate from the library interchange format.

| Required fields | Type and constraints |
| --- | --- |
| `event_id`, `source_id`, `revision`, `claim_id` | Nonempty strings. Unique event ID, immutable source ID, source digest or version, stable claim ID within the source |
| `raw_tags`, `original_moves`, `subject` | Arrays of strings. Preserve original values and order in the first two |
| `medium`, `reviewer`, `model`, `rubric`, `reviewed_at` | Strings. Use human or actual tool/model, rubric version and ISO UTC timestamp |
| `evidence` | Object with scope (missing, cover, still, partial, full, interactive), locator, observation, interpretation and alternative as strings. Explain missing evidence explicitly |
| `class`, `confidence`, `quality` | A/B/C/D/E/U, high/medium/low, object with integer visibility, specificity and transfer scores. Use null quality if unassessable |
| `disposition`, `reason`, `candidate_moves` | One of queue, inspiration, read-later, personal, link, set-aside, hold. Require a reason and an array of canonical IDs, empty unless qualified |
| `duplicate_of`, `supersedes`, `adjudicator` | Nullable strings. Require a different retained source ID for a duplicate, the previous event ID for a revision and reviewer identity for adjudication |

## Calibration and escalation

After approval, sample about 50 authorized items across media, previous labels, quality and evidence scope. Include covers, fan work and non-reference saves. Have an independent second provider inspect 10–15 of the same claims blind to the first judgment, within the approved access scope. If sharing is restricted, hold that comparison for an authorized reviewer.

Compare exact class agreement and threshold pass/fail separately, with counts and denominators before reconciliation. Compare candidate move sets where both passed. Send class, eligibility or move disagreements and uncertain cases to the owner with both observations and the missing evidence. Keep the original votes and append the resolution. Report only aggregate counts, recurring disagreement reasons and proposed rubric changes. The owner decides whether to recalibrate or release #57.
