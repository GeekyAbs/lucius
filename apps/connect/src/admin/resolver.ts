import { makeResolver } from "@forge/resolver";

export const adminResolver = makeResolver({
  ping: async () => "pong",
});
