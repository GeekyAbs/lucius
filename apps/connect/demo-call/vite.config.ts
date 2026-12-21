import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { ConnectRequest, type LineSnapshot } from "@lucius/domain";
import { defineConfig } from "vite-plus";
import { callBrief } from "../src/calls/brief.ts";
import type { CallMetadata } from "../src/calls/result.ts";
import { callSettings } from "../src/providers/retell.ts";

process.loadEnvFile(resolve(import.meta.dirname, "../../../.env"));

const env = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in .env, see docs/retell-agent.md`);
  return value;
};

/** KR-PO-2046 from the demo data: the machine shop that goes quiet. Issue keys differ per site. */
const [poKey = "", ...lineKeys] = env("DEMO_CALL_ISSUES").split(",");
const lines = [
  { lineNo: 1, partNumber: "CH-BASE", description: "Chassis base plate, 6061", qtyOrdered: 12 },
  { lineNo: 2, partNumber: "CH-MAST", description: "Sensor mast bracket", qtyOrdered: 24 },
].map((line, i) => ({
  ...line,
  key: lineKeys[i],
  uom: "ea",
  promised: "2026-12-19",
})) as LineSnapshot[];

/** Same settings, opening and variables as a phone call; only the way in is a browser. */
async function startCall(): Promise<Response> {
  const request = ConnectRequest.parse({
    // Connect answers a request once, so every take needs its own id.
    id: `req_${randomUUID().replaceAll("-", "")}`,
    kind: "call",
    lineKeys,
    reason: "no reply after 3 emails, and the parts are past their promised date",
    createdAt: new Date().toISOString(),
    buyer: { name: "Kestrel Robotics" },
    supplier: {
      name: "Ironpine Machine Works",
      timezone: "America/Chicago",
      contactName: "Dana Ruiz",
      phone: "+1-312-555-0142",
    },
  });
  const metadata: CallMetadata = {
    poKey: poKey as CallMetadata["poKey"],
    requestId: request.id,
    lineKeys: request.lineKeys,
    source: "call",
  };
  return fetch("https://api.retellai.com/v3/create-web-call", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env("RETELL_API_KEY")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ...callSettings({
        ...callBrief(request, "KR-PO-2046", lines, {}, "call"),
        metadata,
        webhookUrl: env("CONNECT_WEBHOOK_URL"),
      }),
      agent_id: env("RETELL_AGENT_ID"),
      agent_version: "latest_published",
    }),
  });
}

const PORT = 5179;
const ORIGIN = `http://localhost:${PORT}`;

// The API key stays in this process; the page only gets the token for one call.
export default defineConfig({
  root: import.meta.dirname,
  server: { host: "localhost", port: PORT, strictPort: true },
  plugins: [
    {
      name: "start-call",
      configureServer(server) {
        server.middlewares.use("/start-call", (req, res) => {
          if (req.method !== "POST") return void res.writeHead(405).end();
          // Another site open in the same browser must not start calls on our key.
          if (req.headers.origin !== ORIGIN) return void res.writeHead(403).end();
          startCall()
            .then(async (call) => {
              const body = await call.text();
              res.writeHead(call.status).end(body);
            })
            .catch((err: unknown) => res.writeHead(500).end(String(err)));
        });
      },
    },
  ],
});
