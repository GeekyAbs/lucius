/// <reference lib="dom" />
import { type CreateWebCallResponse, RetellWebClient } from "retell-client-js-sdk";

const status = document.querySelector<HTMLElement>("#status")!;
const button = document.querySelector<HTMLButtonElement>("#call")!;
const client = new RetellWebClient();
let live = false;
let startedAt = 0;

function show(text: string, label: string, isLive = false) {
  live = isLive;
  status.textContent = text;
  button.textContent = label;
  button.disabled = false;
  button.classList.toggle("live", isLive);
}

const clock = () => {
  const seconds = Math.floor((Date.now() - startedAt) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

client.on("call_started", () => {
  startedAt = Date.now();
  show("0:00", "Hang up", true);
});
client.on("call_ended", () => show("Call ended. The result lands on the order.", "Answer again"));
client.on("error", (error: unknown) => {
  client.stopCall();
  show(`Call failed: ${String(error)}`, "Try again");
});
setInterval(() => {
  if (live) status.textContent = clock();
}, 500);

button.addEventListener("click", async () => {
  if (live) return client.stopCall();
  button.disabled = true;
  status.textContent = "Connecting";
  try {
    const res = await fetch("/start-call", { method: "POST" });
    if (!res.ok) throw new Error(await res.text());
    const call = (await res.json()) as CreateWebCallResponse;
    await client.startCall({
      callId: call.call_id,
      accessToken: call.access_token,
      ...(call.transport ? { transport: call.transport } : {}),
      ...(call.ice_servers ? { iceServers: call.ice_servers } : {}),
    });
  } catch (error) {
    show(`Call failed: ${String(error)}`, "Try again");
  }
});
