import type { Tone } from "@/ui/primitives";
import { amountInWords, currency, prettyDate, sum } from "@/lib/format";
import { COURIER_CONDITIONS, type SalesEntry } from "@/lib/models";
import { print } from "@/lib/print-service";

export function courierLabel(row: Pick<SalesEntry, "courierCondition">): string {
  if (!row.courierCondition) return "Counter";
  return COURIER_CONDITIONS.find((c) => c.value === row.courierCondition)?.label ?? "Courier";
}

export function courierTone(row: Pick<SalesEntry, "courierCondition">): Tone {
  if (!row.courierCondition) return "neutral";
  return (COURIER_CONDITIONS.find((c) => c.value === row.courierCondition)?.tone ?? "info") as Tone;
}

export function discountValue(row: Pick<SalesEntry, "discountType" | "discount" | "grossAmount">): number {
  return row.discountType === "Percent" ? ((row.grossAmount ?? 0) * row.discount) / 100 : row.discount;
}

/** The invoice itself, on a letterhead — what a customer gets handed. */
export function printInvoice(invoice: SalesEntry): void {
  print.document({
    title: "Sales invoice",
    documentNo: invoice.invoiceNo,
    status: (invoice.dueAmount ?? 0) > 0.5 ? "Due" : "Paid",
    filename: `invoice-${invoice.invoiceNo}`,
    meta: [
      { label: "Date", value: prettyDate(invoice.invoiceDate) },
      { label: "Branch", value: invoice.branchName ?? "—" },
      { label: "Sold by", value: invoice.employeeName || "—" },
      { label: "Payment", value: invoice.paymentMode },
    ],
    parties: [
      { heading: "Billed to", lines: [invoice.customerName || "Walk-in customer", invoice.referredName] },
      { heading: "Delivery", lines: [courierLabel(invoice), invoice.courierName, invoice.remarks] },
    ],
    section: {
      columns: [
        { key: "Item", align: "left" },
        { key: "Serial", align: "left" },
        { key: "Qty", align: "right" },
        { key: "Rate", align: "right" },
        { key: "Amount", align: "right" },
      ],
      rows: invoice.details.map((line) => ({
        Item: line.itemName ?? "—",
        Serial: line.serialNo,
        Qty: line.quantity,
        Rate: line.salesPrice,
        Amount: line.salesPrice * line.quantity,
      })),
      totals: {
        Qty: sum(invoice.details, (line) => line.quantity),
        Amount: invoice.grossAmount ?? 0,
      },
    },
    totals: [
      { label: "Gross", value: currency(invoice.grossAmount) },
      {
        label: `Discount${invoice.discountType === "Percent" ? ` (${invoice.discount}%)` : ""}`,
        value: `− ${currency(discountValue(invoice))}`,
      },
      { label: "Net payable", value: currency(invoice.netAmount), strong: true },
      { label: `Received (${invoice.paymentMode})`, value: currency(invoice.receiveAmount) },
      { label: "Due", value: currency(invoice.dueAmount) },
    ],
    amountInWords: amountInWords(invoice.netAmount),
    note: invoice.remarks || undefined,
    signatures: ["Received by", `For ${invoice.branchName ?? "the branch"}`],
  });
}
