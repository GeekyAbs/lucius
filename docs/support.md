# Get help with Lucius

Most setup problems come from a Jira setting outside the app. Check the list below first, then [open an issue](https://github.com/Itz-Agasta/lucius/issues/new) with what you did, what you expected and what happened. Issues are public, so leave out supplier names, email addresses and other private details.

## Setup problems

- **Jira asks you to allow access**: it asks each person once. Allow it, then click the button again.
- **“Jira still holds the key K2”**: a deleted space keeps its key while it’s in the trash. Delete it for good in **Jira settings > Spaces > Trash**, then load the demo data again.
- **No Purchase order panel on an order**: click **Show the panels** in the **Setup** list on the Lucius page.
- **No Expediter in Rovo**: your site needs Rovo chat, which free developer sites don’t have.

## Email problems

The space’s **Email logs** page shows what Jira couldn’t send and what came in:

- **The supplier got no email**: check that mail is enabled in **Jira settings > System > Outgoing mail**, and that the supplier confirmed their address.
- **The supplier’s reply is missing**: look under **Incoming emails**. “Customer doesn’t have the required permissions” means portal-only customers aren’t allowed yet. [Let suppliers reply by email](setup.md#let-suppliers-reply-by-email) has the setting.
- **“Forge LLM is over its hourly limit”**: every site with Lucius shares $1 of AI use an hour. Wait an hour, then send the test reply again. Lucius doesn’t go back to an email that arrived in the meantime, so ask the supplier to send it again.
- **“Already chased in the last 24 hours”**: Lucius emails each order at most once a day, so the supplier isn’t flooded. Try again tomorrow.

## Stop Lucius from emailing a supplier

On the Lucius page, set the supplier’s **Chased by** to **Nobody**. To stop everything, uninstall the app in **Atlassian Administration > Apps > Sites > your site > Connected apps**.
