import { IsoDate, LineSnapshot } from "@lucius/domain";

/** A Saturday. Every relative date in the cases is read from here. */
export const TODAY = IsoDate.parse("2026-12-19");

type Row = [part: string, description: string, qty: number, price: number, promised: string];

const order = (poKey: string, currency: string, rows: Row[]): LineSnapshot[] =>
  rows.map(([partNumber, description, qtyOrdered, amountMinor, promised], i) =>
    LineSnapshot.parse({
      key: `${poKey}${i + 1}`,
      poKey,
      lineNo: i + 1,
      partNumber,
      description,
      qtyOrdered,
      qtyConfirmed: null,
      uom: "ea",
      unitPrice: { amountMinor, currency },
      promised,
      predicted: null,
      status: "pending",
    }),
  );

/** Fictional orders from Kestrel Robotics. */
export const orders = {
  motor: order("PRC-1", "USD", [["MC-400", "Motor controller, 48 V", 60, 18500, "2026-12-24"]]),
  sensors: order("PRC-2", "EUR", [
    ["LD-360", "Lidar sensor", 12, 64000, "2027-01-15"],
    ["IMU-9", "9-axis IMU module", 24, 8900, "2027-01-15"],
  ]),
  harness: order("PRC-3", "USD", [["HN-2210", "Main power harness", 40, 5600, "2027-01-08"]]),
  hardware: order("PRC-4", "USD", [
    ["FS-M4", "M4 fastener kit", 5000, 12, "2026-12-28"],
    ["CN-JST", "JST connector", 800, 45, "2026-12-28"],
    ["CN-XT60", "XT60 connector", 200, 110, "2026-12-28"],
  ]),
  frame: order("PRC-5", "USD", [
    ["CH-BASE", "Chassis base plate", 20, 42000, "2027-01-11"],
    ["CH-MAST", "Mast bracket", 20, 21000, "2027-01-11"],
  ]),
  battery: order("PRC-6", "INR", [["BP-48V", "48 V battery pack", 30, 1450000, "2027-01-20"]]),
};
export type OrderName = keyof typeof orders;
