import assert from "node:assert/strict";
import test from "node:test";
import {
  PAYMENT_DESTINATION,
  buildPaymentRedirectUrl,
  createPaymentRedirector
} from "./payment.mjs";

const validInvoice = {
  orderId: "ord_123456789abc",
  amountMinor: 125000,
  currency: "IRR",
  confirmed: true
};

test("uses the fixed HTTPS destination and passes only the order ID", () => {
  const result = new URL(buildPaymentRedirectUrl(validInvoice));
  assert.equal(result.origin, PAYMENT_DESTINATION);
  assert.equal(result.pathname, "/");
  assert.equal(result.searchParams.get("order_id"), validInvoice.orderId);
  assert.equal([...result.searchParams.keys()].length, 1);
  assert.equal(result.searchParams.has("amountMinor"), false);
  assert.equal(result.searchParams.has("amount"), false);
});

test("rejects an amount that the customer has not confirmed", () => {
  assert.throws(
    () => buildPaymentRedirectUrl({ ...validInvoice, confirmed: false }),
    /explicitly confirm/
  );
});

test("rejects zero, negative, fractional, and unsafe amounts", () => {
  for (const amountMinor of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(
      () => buildPaymentRedirectUrl({ ...validInvoice, amountMinor }),
      /positive safe integer/
    );
  }
});

test("requires a valid order ID and ISO currency code", () => {
  assert.throws(
    () => buildPaymentRedirectUrl({ ...validInvoice, orderId: "short" }),
    /orderId/
  );
  assert.throws(
    () => buildPaymentRedirectUrl({ ...validInvoice, currency: "irr" }),
    /Currency/
  );
});

test("rejects a destination outside the configured HTTPS root", () => {
  assert.throws(
    () => buildPaymentRedirectUrl(validInvoice, "https://example.com"),
    /configured HTTPS root/
  );
});

test("keeps live redirection disabled unless explicitly enabled", () => {
  const location = { assign() {} };
  const redirect = createPaymentRedirector({ location, enabled: false });
  assert.throws(() => redirect(validInvoice), /disabled/);
});

test("blocks repeated redirects from the same redirector instance", () => {
  const calls = [];
  const location = { assign(url) { calls.push(url); } };
  const redirect = createPaymentRedirector({ location, enabled: true });
  const first = redirect(validInvoice);
  const second = redirect(validInvoice);
  assert.equal(first.redirected, true);
  assert.equal(second.redirected, false);
  assert.equal(second.reason, "already_redirecting");
  assert.equal(calls.length, 1);
  assert.equal(calls[0], first.url);
});

test("requires a browser location assign function", () => {
  assert.throws(() => createPaymentRedirector({ location: null }), /location object/);
});
