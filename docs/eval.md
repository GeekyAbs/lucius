# How accurately Lucius reads supplier emails

`eval/` holds 69 fictional supplier emails for Kestrel Robotics orders, each with the changes a careful buyer would take from it. The eval runs core’s own reader on Forge LLM, with the same prompt, models and checks as a real reply, and scores what comes out.

## Result of the latest run

Run on 2026-12-22, Claude Haiku 5.5 first and Sonnet 5.5 when Haiku is unsure or a check fails (7 of the 69):

| Change            | Right    | Wrong or extra |
| ----------------- | -------- | -------------- |
| `ship_date`       | 23 of 23 | 0              |
| `quantity`        | 9 of 9   | 0              |
| `backorder`       | 6 of 6   | 0              |
| `confirmation`    | 10 of 10 | 0              |
| `price`           | 5 of 5   | 0              |
| `substitution`    | 4 of 4   | 0              |
| `check_back`      | 4 of 4   | 0              |
| `tracking_number` | 5 of 5   | 0              |
| `lead_time`       | 3 of 3   | 0              |
| `unit`            | 2 of 2   | 0              |
| `payment_terms`   | 2 of 2   | 0              |

![Every one of the 69 test emails read fully right, with a bar for each kind of change](images/eval.png)

- **Replies read fully right:** 69 of 69
- **Vague replies turned into a question:** 6 of 6
- **Wrong changes applied without a buyer:** 0

The run before got 67. Its two misses, a Japanese confirmation and “we will ship as soon as possible”, came out right this time. Nothing we changed was aimed at them, so treat the difference as the model varying from run to run.

## How earlier runs compare

Each run read every email once:

| Run              | Fully right | Wrong and applied | What changed after it                                                                         |
| ---------------- | ----------- | ----------------- | --------------------------------------------------------------------------------------------- |
| 2026-12-19 first | 55 of 60    | 0                 | A schema bug: a backorder without a date, or a parcel without a carrier, lost the whole reply |
| 2026-12-19       | 57 of 60    | 0                 | Lead time, unit, payment terms and a rule for dates without a year, with nine new cases       |
| 2026-12-21 first | 66 of 69    | 1                 | “On their way” was read as shipping today. The prompt now says that is not a ship date        |
| 2026-12-21       | 67 of 69    | 0                 | The prompt no longer lets the model choose a line the supplier did not name                   |
| 2026-12-22       | 69 of 69    | 0                 |                                                                                               |

On the first 60 emails alone, the last run gets all 60. Every answer is in `eval/results/`.

## What the number leaves out

Read the result with these limits in mind:

- We wrote the emails ourselves. Real ones are messier: attachments, long threads, tables.
- We changed the prompt once after seeing a wrong answer on one of these emails, so later runs are a little kinder than a fresh set would be.
- It is one run. The model can answer a borderline email differently the next time: the vague reply above was missed in one run and a question in the others.
- Only one of the 69 leaves out which line it means on an order with several, and the right answer there is a question. A clear date with no line named is covered by unit tests, not by this eval.
- 10 of the 69 are not in English, which is too few to claim anything per language.

## How the eval scores a reply

A reply counts as fully right only if every expected change is there and nothing extra is:

- **Right** means the same line, kind and value. Wording, quotes and the description of a substitute part don’t count. Units and payment terms are free text, so their numbers and key words are compared.
- A case can list changes that are also fair to report, like a date restated with a confirmation. They count neither for nor against.
- Every other change is extra. An extra that would have been applied without a buyer is listed by name, because that is the mistake that costs something.

## Run the eval yourself

The eval needs a Forge login, because it runs on your development site:

```bash
just eval-run      # deploys core to development with the eval in it; starts within about five minutes
just eval-report   # saves the answers from the logs and scores them
just deploy core   # takes the eval off again
```

`node eval/src/report.ts eval/results/<run>.json` scores a saved run again, without Forge. A run costs well under $1 of Forge LLM usage, which is also the hourly limit for an app that isn’t paid.
