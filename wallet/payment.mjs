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
 * Builds the fixed payment destination URL.
 * Only order_id is sent. The receiving server must load the authoritative
 * amount and currency from its own persisted order record.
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
 * Creates a one-shot redirect function. Live redirects remain disabled
 * unless the receiving domain and server-side order lookup have been verified.
 */
export function createPaymentRedirector({
  location,
  enabled = false,
  destination = PAYMENT_DESTINATION
} = {}) {
  if (!location || typeof location.assign !== "function") {
    throw new TypeError("A browser location object with assign() is required.");
  }

  let inProgress = false;

  return function redirectAfterConfirmation(invoice) {
    if (inProgress) {
      return { redirected: false, reason: "already_redirecting" };
    }

    const url = buildPaymentRedirectUrl(invoice, destination);

    if (enabled !== true) {
      throw new Error("Live payment redirect is disabled until the destination and order lookup are verified.");
    }

    inProgress = true;
    try {
      location.assign(url);
    } catch (error) {
      inProgress = false;
      throw error;
    }

    return { redirected: true, url };
  };
}
