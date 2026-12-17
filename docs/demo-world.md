# Demo world (draft)

Everything here is fictional. The loader builds it on an empty site in one click; every area tests against it.

## Company and plan

**Kestrel Robotics** builds the **K2** warehouse robot.

- Jira project **K2** (software): milestones EVT (9 days from seed time), DVT, PVT; release **1.0**; build tasks (motor bring-up, chassis assembly, sensor calibration), test slots (thermal chamber, drop test).
- JSM project **Procurement**: one request per PO, one child work item per line; lines "block" the build tasks that need them.
- Dates are relative to the moment of seeding, so the demo is always live.

## Suppliers (6, varied on purpose)

| Supplier                 | Where   | Parts                 | Behaviour                         |
| ------------------------ | ------- | --------------------- | --------------------------------- |
| a motor controller maker | China   | motor controllers     | Partial shipments, customs delays |
| a sensor maker           | Germany | lidar, IMU            | Reliable, replies in German       |
| a battery pack maker     | India   | battery packs         | Slow replies, often "check back"  |
| a machine shop           | US      | chassis parts         | Goes quiet; the phone-call case   |
| a cable assembler        | US      | harnesses             | Substitutes parts                 |
| a distributor            | US      | fasteners, connectors | Fast, confirms by button          |

Names, contacts and emails are made up and use reserved domains (`example.com`) or tester-supplied addresses.

## Data

- ~14 POs, ~30 lines, with history of past POs per supplier (promised vs actual) so predicted dates have numbers behind them.
- 3 Atlassian teams: Mechanical, Electrical, Supply.
- Simulator reply library: one reply per demo beat (customs partial, vague "next week", German confirmation, substitution, tracking number, "check back Thursday", injection attempt).
