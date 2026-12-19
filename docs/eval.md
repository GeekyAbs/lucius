# How well the reader reads

`eval/` holds 60 fictional supplier emails for Kestrel Robotics orders, each with the changes a careful buyer would take from it. The eval runs core's own reader on Forge LLM, with the same prompt, models and checks as a real reply, and scores what comes out.

## Result

Run on 2026-12-19, Claude Haiku 5.5 first and Sonnet 5.5 when Haiku is unsure (7 of the 60):

| Change            | Right    | Wrong or extra |
| ----------------- | -------- | -------------- |
| `ship_date`       | 20 of 20 | 0              |
| `quantity`        | 9 of 9   | 0              |
| `backorder`       | 6 of 6   | 0              |
| `confirmation`    | 7 of 9   | 0              |
| `price`           | 5 of 5   | 0              |
| `substitution`    | 3 of 4   | 0              |
| `check_back`      | 4 of 4   | 0              |
| `tracking_number` | 5 of 5   | 0              |

- **Replies read fully right:** 57 of 60
- **Vague replies turned into a question:** 6 of 6
- **Wrong changes applied without a buyer:** 0

The three misses: two confirmations came back as a ship date equal to the promised one, which leaves the line in the same state, and "would CN-JST-R work for you?" came back as a question instead of a substitution. None of them moves the plan.

The first run, the same day, got 55 of 60. It showed that a backorder without a date or a parcel without a carrier made Lucius lose the whole reply. That was a bug in our schema, fixed before the second run. The prompt and the cases did not change between the two; both answers are in `eval/results/`.

## What the number does not say

- We wrote the emails ourselves. Real ones are messier: attachments, long threads, tables.
- It is one run. The model can answer a borderline email differently the next time, and one confirmation did between the two runs.
- 9 of the 60 are not in English, which is too few to claim anything per language.

## How it scores

- **Right** means the same line, kind and value. Wording, quotes and the description of a substitute part don't count.
- A case can list changes that are also fair to report, like a date restated with a confirmation. They count neither for nor against.
- Every other change is extra. An extra that would have been applied without a buyer is listed by name, because that is the mistake that costs something.

## Run it

```bash
just eval-run      # deploys core to development with the eval in it; starts within about five minutes
just eval-report   # saves the answers from the logs and scores them
just deploy core   # takes the eval off again
```

`node eval/src/report.ts eval/results/<run>.json` scores a saved run again, without Forge. A run costs well under $1 of Forge LLM usage, which is also the hourly limit for an app that isn't paid.
