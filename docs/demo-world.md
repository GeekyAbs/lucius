# The demo company, Kestrel Robotics

Everything here is fictional. **Load demo data** on the Lucius admin page builds it, once the `PRC` space exists ([setup](setup.md#create-the-space-and-load-the-demo-data)).

Loading takes about a minute. It works in slices that each fit a Forge resolver’s 25 seconds, and remembers what it made, so clicking again after a failure carries on. To start over with fresh dates, delete the K2 space, then delete it from the trash too, because the trash keeps its key; the old POs stay until you delete them too.

## Company and plan

**Kestrel Robotics** builds the **K2** warehouse robot.

- Jira project **K2** (software): milestones EVT (9 days from seed time), DVT and PVT, each blocking the next; release **1.0** two days after PVT, so a late EVT part reaches it; build tasks (motor bring-up, chassis assembly, sensor calibration), test slots (thermal chamber, drop test).
- JSM project **Procurement** (key `PRC`): one request per PO, one child work item per line; lines “block” the build tasks that need them.
- Dates are relative to the moment of seeding, so the demo is always live.

## Suppliers (6, varied on purpose)

| Supplier                | Where   | Parts                 | Behaviour                         |
| ----------------------- | ------- | --------------------- | --------------------------------- |
| Jadecrest Motion Co.    | China   | motor controllers     | Partial shipments, customs delays |
| Brennwald Sensorik GmbH | Germany | lidar, IMU            | Reliable, replies in German       |
| Tarangini Cells Pvt Ltd | India   | battery packs         | Slow replies, often “check back”  |
| Ironpine Machine Works  | US      | chassis parts         | Goes quiet; the phone-call case   |
| Copperleaf Harness Co.  | US      | harnesses             | Substitutes parts                 |
| Quillbridge Components  | US      | fasteners, connectors | Fast, confirms by button          |

Names, contacts and emails are made up and use reserved domains (`example.com`) or tester-supplied addresses.

## Data

- 14 purchase orders (POs) and their lines, with history of past POs per supplier (promised vs actual) so predicted dates have numbers behind them.
- 3 teams: Mechanical, Electrical, Supply, as labels on the build work. To see them through Teamwork Graph, [link Atlassian teams with these names](setup.md#connect-confluence-and-teamwork-graph).
- Simulator reply library: one reply per demo beat (customs partial, vague “next week”, German confirmation, substitution, tracking number, “check back Thursday”, injection attempt).
