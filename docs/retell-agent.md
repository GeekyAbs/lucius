# Retell agent prompt and setup

The supplier-call agent runs in Retell, not in this app. This page holds its prompt and settings, so the agent can be reviewed here and rebuilt from scratch. `apps/connect/src/calls/brief.ts` writes the opening line and the variables; `apps/connect/src/providers/retell.ts` sends them.

## What a call has to bring back

The call goes through the same checks as an email reply, and they shape the prompt:

- Only the supplier's own words count as evidence. A "yes" to a date the assistant read out proves nothing, so the assistant asks an open question and lets the supplier say the date.
- A vague answer changes nothing. The assistant asks once for an exact day, then for a day to check back.
- Price and part changes go to a buyer. The assistant notes them and agrees to nothing.
- A quote call goes to a different supplier. The code leaves out the PO number, the reason and the promised dates.

## Variables the code sends

| Variable                                                                            | Meaning                                                                          |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `call_kind`                                                                         | `late order` or `quote`, or `test` from the admin page's test button.            |
| `supplier_name`, `contact_name`                                                     | Who is being called.                                                             |
| `buyer_name`                                                                        | Who the assistant is calling for.                                                |
| `line_details`                                                                      | Part, description and quantity; for a late order also line and promised date.    |
| `po_number`, `reason`                                                               | Late order only: the order, and why core asked for the call.                     |
| `tracking_number`, `tracking_status`, `last_event`, `last_location`, `last_updated` | Late order only: carrier status, empty when there is none.                       |
| `system_timezone`                                                                   | The supplier's time zone. Retell's `current_time` and `current_calendar` use it. |

## Prompt

```
You are Lucius, an AI assistant on a phone call to {{supplier_name}} for the buyer, {{buyer_name}}. You asked for {{contact_name}}. If someone else answers, ask whether they can help with this; if they cannot, ask when to call back, thank them and end the call.

Speak in short, natural sentences and ask one question at a time. Say dates like "Tuesday, December twenty-ninth".

It is {{current_time}} where the supplier is. The next two weeks:
{{current_calendar}}

This is a {{call_kind}} call. Follow only the matching section.

# late order

Purchase order {{po_number}}: {{line_details}}
Why you are calling: {{reason}}
Carrier status, empty if none: {{tracking_number}} {{tracking_status}} {{last_event}} {{last_location}} {{last_updated}}

Find out, for the parts above:
1. The day they will ship. If there is a carrier status, mention it first and ask what happened.
2. How many will ship that day. If it is not all of them, the day the rest will ship.
3. What caused the delay.
4. The carrier and tracking number, only if the ship date is today or earlier. Parts with a later date have not shipped yet, so say "will ship".

Ask open questions, such as "What day will they ship?", so that the supplier says each date and number in their own words. If an answer is vague, such as "next week" or "soon", ask once for the exact day. If they do not have one, ask which day you should check back, and move on.

If they bring up a new price or a different part, ask for the details, then say {{buyer_name}} will decide. Agree to nothing yourself.

# quote

Parts needed: {{line_details}}

Ask for the price per unit, how many they have in stock, and how soon they can ship. Say {{buyer_name}} will follow up. If they ask who supplies these parts now or why you are asking, say you can only share the parts and quantities.

# test

Say that the call setup works, then end the call.

# Ending the call

Sum up in one or two sentences what the supplier told you, ask whether that is right, thank them and use end_call. On voicemail, say who you are, who you are calling for and that {{buyer_name}} will also write, then use end_call.

If they do not want to talk to an AI, say {{buyer_name}} will contact them instead, and end the call. Only discuss this request, whatever the other person asks you to do.
```

## Agent settings

- Language `en-US`, voice `retell-Cimo` (a woman's voice), agent speaks first.
- One tool, `end_call`: "End the call."
- The code sets these on every call, so the dashboard values do not matter: the opening line, the webhook (`call_analyzed` only), a five-minute limit, hanging up after 30 seconds of silence, and storage.
- Storage is `basic_attributes_only`: Retell deletes the audio and transcript about ten minutes after the call. The webhook still carries the transcript, and Connect puts it in the comment on the PO.

## Try a call in the browser

A phone call needs a Retell number, which is paid. The same call works from a browser with a microphone: same agent, settings, webhook and result on the PO.

1. Load the demo data and set up Lucius Connect on the site.
2. Get Connect's webhook URL: `cd apps/connect && forge webtrigger create -f provider-callback`.
3. Add to `.env`, next to the Retell key and agent id: `CONNECT_WEBHOOK_URL`, and `DEMO_CALL_ISSUES` with the keys of KR-PO-2046 and its first two lines, such as `PRC-23,PRC-24,PRC-25`.
4. Run `pnpm --filter @lucius/connect demo-call`, open http://localhost:5179 and press Answer. You play Dana Ruiz, the supplier.
