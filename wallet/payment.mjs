export const PAYMENT_DESTINATION = "https://www.daramadsaza.ing.ng";

const ALLOWED_ORIGIN = new URL(PAYMENT_DESTINATION).origin;
const ORDER_ID_PATTERN = /^[A-Za-z0-9_-]{12,128}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;

function validateFinalInvoice(invoice) {
  if (!invoice || typeof invoice !== "object") {
    throw new TypeError("A final invoice is required.");
  }
  if (invoice.confirmed !== true) {
    throw new Error("The customer must explicitly confirm the final amount.");
  }
  if (!Number.isSafeInteger(invoice.amountMinor) || invoice.amountMinor <= 0) {
    throw new TypeError("The server-calculated amountMinor must be a positive safe integer.");
  }
  if (typeof invoice.currency !== "string" || !CURRENCY_PATTERN.test(invoice.currency)) {
    throw new TypeError("Currency must be a three-letter uppercase ISO 4217 code.");
  }
  if (typeof invoice.orderId !== "string" || !ORDER_ID_PATTERN.test(invoice.orderId)) {
    throw new TypeError("A valid, high-entropy orderId is required.");
  }
  return invoice;
}

/**
 * Builds the fixed handoff URL. Only order_id is sent; the receiving server
 * must load the authoritative amount and currency from its own order record.
 */
export function buildPaymentRedirectUrl(invoice, destination = PAYMENT_DESTINATION) {
  const validInvoice = validateFinalInvoice(invoice);
  const target = new URL(destination);

  if (
    target.protocol !== "https:" ||
    target.origin !== ALLOWED_ORIGIN ||
    target.pathname !== "/" ||
    target.search !== "" ||
    target.hash !== "" ||
    target.username !== "" ||
    target.password !== ""
  ) {
    throw new TypeError("The payment destination must be the configured HTTPS root URL.");
  }

  target.searchParams.set("order_id", validInvoice.orderId);
  return target.toString();
}

/**
 * Creates a one-shot handoff. verifyOrder MUST call the project's trusted
 * server endpoint and return the persisted order, not trust browser values.
 * Expected server result: { orderId, amountMinor, currency,
 * status: "awaiting_payment", paymentAllowed: true }.
 */
export function createPaymentRedirector({
  location,
  enabled = false,
  destination = PAYMENT_DESTINATION,
  verifyOrder
} = {}) {
  if (!location || typeof location.assign !== "function") {
    throw new TypeError("A browser location object with assign() is required.");
  }
  if (typeof verifyOrder !== "function") {
    throw new TypeError("A server-side order verification function is required.");
  }

  let inProgress = false;

  return async function redirectAfterConfirmation(invoice) {
    if (inProgress) {
      return { redirected: false, reason: "already_redirecting" };
    }

    const validInvoice = validateFinalInvoice(invoice);
    if (enabled !== true) {
      throw new Error("Live payment redirect is disabled until the destination and order lookup are verified.");
    }

    inProgress = true;
    try {
      const serverOrder = await verifyOrder(validInvoice.orderId);

      if (!serverOrder || typeof serverOrder !== "object") {
        throw new Error("The server did not return a verified order.");
      }
      if (
        serverOrder.orderId !== validInvoice.orderId ||
        serverOrder.amountMinor !== validInvoice.amountMinor ||
        serverOrder.currency !== validInvoice.currency
      ) {
        throw new Error("The final order amount or currency changed. Recalculate and ask the customer to confirm again.");
      }
      if (serverOrder.status !== "awaiting_payment" || serverOrder.paymentAllowed !== true) {
        throw new Error("The order is not eligible for payment.");
      }

      const url = buildPaymentRedirectUrl({ ...serverOrder, confirmed: true }, destination);
      location.assign(url);
      return { redirected: true, url };
    } catch (error) {
      inProgress = false;
      throw error;
    }
  };
}
