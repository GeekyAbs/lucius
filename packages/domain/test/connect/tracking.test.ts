import { describe, expect, test } from "vite-plus/test";
import { carrierNamed, guessCarrier } from "../../src/index.ts";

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

describe("carrierNamed", () => {
  test("finds the carrier in the way people write it", () => {
    expect(carrierNamed("FedEx Express")).toBe("fedex");
    expect(carrierNamed("DHL")).toBe("dhl");
    expect(carrierNamed("United Parcel Service")).toBe("ups");
    expect(carrierNamed("Federal Express")).toBe("fedex");
    expect(carrierNamed("US Postal Service")).toBe("usps");
  });

  test("returns null for a carrier we cannot check", () => {
    expect(carrierNamed("Maersk")).toBeNull();
    expect(carrierNamed("Upsala Freight")).toBeNull();
  });

  test("returns null when the reply names more than one", () => {
    expect(carrierNamed("UPS or FedEx")).toBeNull();
  });
});
