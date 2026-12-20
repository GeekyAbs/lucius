import { describe, expect, test } from "vite-plus/test";
import { guessCarrier } from "../../src/index.ts";

describe("guessCarrier", () => {
  test("recognises the four carriers", () => {
    expect(guessCarrier("1Z999AA10123456784")).toBe("ups");
    expect(guessCarrier("9400111899223197428490")).toBe("usps");
    expect(guessCarrier("123456789012")).toBe("fedex");
    expect(guessCarrier("1234567890")).toBe("dhl");
  });

  test("tolerates spaces, dashes and lower case", () => {
    expect(guessCarrier(" 1z999aa10123456784 ")).toBe("ups");
    expect(guessCarrier("1Z-999-AA1-0123-4567-84")).toBe("ups");
  });

  test("returns null when it cannot tell", () => {
    expect(guessCarrier("not-a-number")).toBeNull();
    expect(guessCarrier("12345")).toBeNull();
  });
});
