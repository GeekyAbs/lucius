# Set up Lucius on your site

This page takes you from the install links to a loaded demo company, in about ten minutes. When you’re done, follow [the tour](tour.md) to watch a late part move a build plan.

## What you need

You need site admin rights and an Atlassian Cloud site with these apps:

- **Jira** and **Jira Service Management (JSM)**: required
- **Confluence**: for the weekly supplier scorecard
- **Rovo**: for the Expediter chat agent. Free developer sites have no Rovo chat; paid plans and Forge demo sites do

If you have no site to test on, [create a free developer site](https://go.atlassian.com/cloud-dev).

## Install the apps

Lucius works on its own. Lucius Connect is an optional add-on that reaches outside Atlassian for tracking checks, news alerts and phone calls, and comes with its service keys built in.

1. [Install Lucius](https://dub.sh/lucius-jira)
2. For the add-on, [install Lucius Connect](https://dub.sh/lucius-connect)

The links open Atlassian’s own install page, where you pick your site.

## Create the space and load the demo data

Lucius keeps purchase orders (POs) in a JSM space, which you create by hand because an app can’t:

1. In Jira, select **Create space > Service management > General service management**, then **Use template**.
2. Give it any name and the key `PRC`. If Jira asks for a type, choose **Company-managed**.
3. Open **Jira settings > Marketplace apps > Lucius**.
4. Click **Load demo data**. If Jira asks you to allow access, allow it and click again.

In about a minute you have Kestrel Robotics, a fictional company nine days from its first robot build. It has a `K2` build space, 14 purchase orders from six suppliers and their delivery history, all dated from today.

The **Setup** list on the Lucius page shows what is done and what is left to check by hand. You can now take [the tour](tour.md).

## Let suppliers reply by email

The demo suppliers have made-up addresses. To play one from your own inbox, open the site to outside mail first:

1. In **Atlassian Administration > Apps > Sites > your site > Service Collection > Portal-only customers**, turn on **Allow customers to get support in Jira Service Management**. Without it, Jira refuses mail from outside addresses.
2. In **Jira settings > System > Outgoing mail**, check that mail is enabled. Forge demo sites start with it disabled.

Then answer an order as its supplier:

1. Open an order in `PRC` and add an address with no account on your site under **Request participants**.
2. Confirm the address from the email Jira sends to it. Jira sends no notifications to an address before that.
3. In the order’s **Purchase order** panel, click the **Email** button.
4. Answer the email in your own words, in any language.

Lucius reads the reply when Jira adds it to the order. It emails each order at most once a day, whoever asks.

## Choose who chases each supplier

Under **Suppliers** on the Lucius page, two settings decide how much Lucius does by itself:

- **Chased by**: Lucius, a buyer, or nobody
- **Plan moves to**: the date the supplier promises, or that date plus the days they run over at the median

## Connect Confluence and Teamwork Graph

Both are on one page, in **Atlassian Administration > Apps > Sites > your site > Connected apps > Lucius > View app details > Connections**:

- **Confluence**: click **Connect**, review the permissions and click **Connect** again. You need this for the supplier scorecard
- **Lucius supply**: click **Connect** to add orders and suppliers to Teamwork Graph, Atlassian’s index of work across apps, so Search and Rovo can find them

To publish the scorecard the first time:

1. On the Lucius page, find **Supplier scorecard** and pick a Confluence space. A new Confluence site has none, so create one first.
2. Click **Publish scorecard**. After that, Lucius adds a page for each new week.

Teamwork Graph can also show which team is behind the work an order holds up. An app can’t create Atlassian teams, so you link one by hand:

1. In **Teams**, create a team named `Electrical`. The demo tasks use the names `Electrical`, `Mechanical` and `Supply`.
2. Open the `K2` space, select the team icon next to its name, search for the team and select **Add**.
3. On the Lucius page, find **Teams behind a purchase order**, enter the work item key of an order, such as `PRC-1` (not its KR-PO number), and click **Show teams**.

## Turn on Lucius Connect

Open **Jira settings > Marketplace apps > Lucius Connect**, choose the `PRC` project, switch on the features you want and click **Save settings**. Phone calls need a phone number. The shared app has none, so its page says calls aren’t set up.

## Use the tools from Claude Code or Cursor

The Expediter’s actions are also Model Context Protocol (MCP) tools:

1. In **Atlassian Administration > Apps > Sites > your site > Connected apps > Lucius > View app details**, find **Expose tools to MCP-compatible apps** and click **Enable tools**.
2. Add this URL to your MCP client as a remote server:

   ```text
   https://mcp.atlassian.com/forge/6243375d-5b24-439a-9f8d-943dd6b9adee
   ```

3. Approve the sign-in, then ask “What’s at risk this week?”

## Limits to know about

- Orders and suppliers come from the demo data. Lucius can’t import them from an ERP system or a spreadsheet yet.
- Lucius reads the text of an email, not its attachments.
- Atlassian limits the AI model to $1 of use an hour for an app that isn’t paid, and every site with Lucius shares it. When it runs out, Lucius stops reading replies until the next hour. See [support](support.md#email-problems).
- Jira keeps the key of a deleted space until you delete it from the trash too. To load the demo data again with fresh dates, do that and delete the old orders in `PRC` first.

If something doesn’t work, see [support](support.md).
