# React to a late part with Jira Automation

Lucius changes the due date of a purchase order line when a supplier slips and marks the line as delayed. Your own automation rules can pick that up to post in Slack or Teams, create a task or email a program manager.

## Create a rule for a slipped line

1. In your `PRC` space, open **Space settings > Automation** and create a rule.
2. Add the trigger **Field value changed** and choose the field **Due date**.
3. Add a **JQL condition** with this query, so only late lines pass:

   ```text
   luciusLineStatus = delayed
   ```

4. Add your action. This text works as a comment or a message:

   ```text
   PO slipped: {{issue.summary}} now ships {{issue.duedate}}.
   ```

To test the rule, send the “customs partial” reply from [the tour](tour.md).

## Line statuses you can search for

`luciusLineStatus` works in any search, filter or dashboard that takes Jira Query Language (JQL):

| Status      | The line                                               |
| ----------- | ------------------------------------------------------ |
| `pending`   | isn’t confirmed by the supplier yet                    |
| `confirmed` | is confirmed on its current date                       |
| `partial`   | is confirmed for less than you ordered                 |
| `delayed`   | has moved later than the plan has room for             |
| `disputed`  | came wrong, broken or short, and the rest is still due |
| `received`  | has arrived                                            |
