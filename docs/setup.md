# Set up Lucius on your site

This page takes you from the install links to a loaded demo company, in about ten minutes. When you’re done, follow [the tour](tour.md) to watch a late part move a build plan.

## What you need

You need site admin rights and an Atlassian Cloud site with these apps:

- **Jira** and **Jira Service Management (JSM)**: required
- **Confluence**: for the weekly supplier scorecard
- **Rovo**: for the Expediter chat agent. Free developer sites have no Rovo chat; paid plans and Forge demo sites do

## Install the apps

Lucius works on its own. Lucius Connect is an optional add-on that reaches outside Atlassian for tracking checks, news alerts and phone calls, and comes with its service keys built in.

1. [Install Lucius in Jira](https://developer.atlassian.com/console/install/6243375d-5b24-439a-9f8d-943dd6b9adee?signature=AYABeBFCLNs2Sz8N3RyEXPumY1AAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBar9IN%2BIoTpHEDQZ66KcZZAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDL2WMWWr7RyDeJ%2BkkAIBEIA73WduRQ7qczqypsXlU%2FXe1w%2BsWXx%2BcrVPKtaeshDB%2FIiM%2BcfQmpG7hjC%2FQZVmLKHL2xWapQTzeu%2F%2FiyUAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFXJ1cWDi2LV02Koq5EkvsMAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMIy58d9lSUNrnC%2BVDAgEQgDun1ZbhegfKxLI2SQMUXIG5oU5swZd%2B9DwBHnuuS1jBRUS%2BY%2Ff17U%2BMPYOigTcSdDpFJB%2BD14KuviVLYgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEARRtOO4ElymIjkQs%2FoumbwYAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwKLqcEFTZvRGIAsIcCARCAO0UNBZ4x8PHMO44NJXHxtV1E045diSbgXYNU%2FyiHTAw8yOCP2TJFuHdbg8HBw7hJtR1hTya0pW%2FCG5yaAgAAAAAMAAAQAAAAAAAAAAAAAAAAAHrvwVvE6Lmfcyab9TZKwc3%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKOpJoack%2F7B4fyN8mru9REdzgv4%2BdVVBPWGhg9vyuntRRAuj7868%2F5kqb2lJYEdzKXP%2FAXCXnRIUBfZHoUtcqireI%3D&product=jira)
2. For the scorecard, [install Lucius in Confluence](https://developer.atlassian.com/console/install/6243375d-5b24-439a-9f8d-943dd6b9adee?signature=AYABeG%2FNcp30G8D14bXIXGLPRRUAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBCiuu2cuIG2HMpoReO6JPhAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDMcpW8WvHJcvLxwtCAIBEIA7%2FUsFZ272hgwAkk%2BUQNyyFsupBtyorPB9MYmd0hyg7cEJfwCyZ36khYhq3n5jTGavb8XDtuG44H4JjZ0AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHaUcQs%2FaBN790WxkSSnqsGAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMW3mh5ggA51dA0dyCAgEQgDv2u%2F7R4te0C%2FmtoH4THp7vwLk372Hk5csYO%2BG%2BysKZBJiK4H7ZJBJM3KhD%2BFsqnbgHu0OlsdgPaeotyQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEASzT9OE4sETC5EYzz%2FEcw38AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyxBYUSoQLy6BvLHewCARCAO%2BSXtpRx%2BkcCgzwNYHcVC2UFsmlrBmtp%2Brd8uDCcmG%2Bupcf31vMtpJwpj3NunuxNmiJ83l%2BH3q5Qq4G2AgAAAAAMAAAQAAAAAAAAAAAAAAAAAEE9OmAJD%2Fh%2Bolez9PJ2Tlf%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIWVANxPnhiDYYpU0pIMrp6LsmGhhO9PEEK3%2BQ33sAYcx7aRZ9HGeIJHJoSaBqN1Oa1Qkg16n61UtYysR1LtQs%2BSuw%3D&product=confluence) too
3. For the add-on, [install Lucius Connect in Jira](https://developer.atlassian.com/console/install/9e5ee9dd-90be-4faf-8d7d-7a33a861a327?signature=AYABeH5Csqj1IPeSmr9U2Zf0MuUAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBGJlRJ3W0cuCGKEQ0f3%2FouwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDDyZrh7SNrKrrQ9rygIBEIA7MxIy2SmtTQ94QTULI3Fjke9ISW8s0sfPs5R8WH5ukEJMUMoapdtWLvT%2F7GcXCVQXYUNDQTYipY76guEAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFd3eKkr8%2FujOgIsX41A9cSAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMwhGdElWPcx916L4zAgEQgDuPHfY6ypIBZDWou6Jf8jhJ7bjeyFFDPB0ENXWbbhdLiyPUBAMaYV7e1J9AENsTIDUm%2BTcL3MkzPYK%2BDAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAQZQX0SRixhmuuXv5zGSD40AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAx0BK8YBVTwGvdtiTsCARCAO2VV6NLz7%2BSRb329sJgOFoOU1U2Q7zyZgRer01ctggWVsrQFxEyBLvCWuMeXhMUnaV0MJJFXKkThWGUlAgAAAAAMAAAQAAAAAAAAAAAAAAAAAAzTYCqgZrWMF0cKl4V0p2v%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJU1cavJludzIa%2BFw0zkpG7IXeNhTXxp%2FI3VjGGj3UK%2FST0871e91qsDDPady5KQ6cFR7CRalfFweZFsW0OMG4i7x8%3D&product=jira)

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

1. In **Atlassian Administration > Apps > Sites > your site > Service Collection > Portal-only customers**, turn on **Allow portal-only customers to get support in Jira Service Management**. Without it, Jira refuses mail from outside addresses.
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

## Publish the weekly scorecard

Under **Supplier scorecard** on the Lucius page, pick a Confluence space and click **Publish scorecard**. After that, Lucius adds a page for each new week.

## Turn on Lucius Connect

Open **Jira settings > Marketplace apps > Lucius Connect**, choose the `PRC` project, switch on the features you want and click **Save settings**. Phone calls need a phone number. The shared app has none, so its page says calls aren’t set up.

## Show orders in Search and Rovo

In **Atlassian Administration > Connectors > Add connector**, choose **Lucius supply**. This adds orders and suppliers to Teamwork Graph, Atlassian’s index of work across apps.

## Use the tools from Claude Code or Cursor

The Expediter’s actions are also Model Context Protocol (MCP) tools:

1. In **Atlassian Administration > Apps > Sites > your site > Connected apps > Lucius > View app details**, turn on **Expose tools to MCP-compatible apps**.
2. Add this URL to your MCP client as a remote server:

   ```text
   https://mcp.atlassian.com/forge/6243375d-5b24-439a-9f8d-943dd6b9adee
   ```

3. Approve the sign-in, then ask “What’s at risk this week?”

## Limits to know about

- Orders and suppliers come from the demo data. Lucius can’t import them from an ERP system or a spreadsheet yet.
- Lucius reads the text of an email, not its attachments.
- Jira keeps the key of a deleted space until you delete it from the trash too. To load the demo data again with fresh dates, do that and delete the old orders in `PRC` first.

If something doesn’t work, see [support](support.md).
