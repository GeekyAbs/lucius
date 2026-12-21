# What Lucius reads, stores and sends

This privacy policy covers two Forge apps, Lucius and Lucius Connect. Lucius stores its data inside Atlassian and, through Jira, emails the suppliers you choose. Lucius Connect sends the data listed below to three services, and only for features you switch on. We run no servers, sell no data and use no analytics. Last updated: 21 December 2026.

## What Lucius reads and stores

Lucius reads work items, comments, releases and users in Jira, requests in Jira Service Management, and the Confluence space you choose for the scorecard.

It stores this data for your site in Forge storage, which Atlassian hosts:

- **Supplier records**: company, contact name, email, phone, country and notes on tone
- **Order history**: promised and actual delivery dates, review decisions, and when each supplier was last emailed
- **Atlassian account IDs**: kept for up to two days, so each buyer gets one digest a day

If an admin connects Teamwork Graph, everyone on the site can search for orders and suppliers. Lucius leaves prices and contact details out of it.

## What suppliers receive

Jira Service Management sends Lucius’s emails to the people on an order. They contain the order number, part numbers, quantities and dates. Most also have a link for each line, to confirm its date or give a new one. Anyone who has a link can answer for that line.

## What we can see

We use the apps’ logs, which Atlassian hosts, to fix problems. A log entry can include work item keys and short quotes from supplier replies. Your site admin can turn off our access to the logs in Atlassian Administration.

## What the AI model sees

Both apps use Forge LLM, Atlassian’s own service, which runs Claude models inside Atlassian. The model receives supplier replies, order lines and the text of outgoing emails. If you use Connect, it also receives call transcripts and news articles.

## What Lucius Connect sends outside Atlassian

Each feature sends data to one service:

| Feature         | Service                                                    | Data sent                                                                                                                                              |
| --------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Phone calls     | [Retell AI](https://www.retellai.com/legal/privacy-policy) | Supplier company, contact name and phone number, the buyer’s name, the order details for the call, and the IDs of the order, its lines and the request |
| Tracking checks | [Shipment Tracking API](https://shipmenttrackingapi.com)   | Carrier and tracking number                                                                                                                            |
| News alerts     | [Exa](https://exa.ai/privacy-policy)                       | A news search that names the supplier’s country, but no company                                                                                        |

On every call, the assistant says it’s an AI. Retell deletes the recording and transcript about ten minutes after the call and keeps basic details such as time, length and cost. Lucius posts the transcript on the order in your site.

## How long data is kept

Atlassian deletes the data in Forge storage 28 days after you uninstall an app, under its [data lifecycle for Forge storage](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/). What Lucius wrote into Jira and Confluence stays in your site until you delete it: work items, comments, pages, and a copy of the supplier records on the purchase order space, which Lucius Connect reads.

## What you’re responsible for

You decide which suppliers Lucius emails or calls, so you need the right to contact them.

For questions, see [support](support.md).
