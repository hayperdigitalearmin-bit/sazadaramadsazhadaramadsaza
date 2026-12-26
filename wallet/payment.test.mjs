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

const verifiedOrder = {
  orderId: validInvoice.orderId,
  amountMinor: validInvoice.amountMinor,
  currency: validInvoice.currency,
  status: "awaiting_payment",
  paymentAllowed: true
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

test("keeps live redirection disabled unless explicitly enabled", async () => {
  const location = { assign() {} };
  const redirect = createPaymentRedirector({
    location,
    enabled: false,
    verifyOrder: async () => verifiedOrder
  });
  await assert.rejects(redirect(validInvoice), /disabled/);
});

test("requires server verification before redirecting", async () => {
  const calls = [];
  const location = { assign(url) { calls.push(url); } };
  const redirect = createPaymentRedirector({
    location,
    enabled: true,
    verifyOrder: async orderId => {
      assert.equal(orderId, validInvoice.orderId);
      return verifiedOrder;
    }
  });
  const result = await redirect(validInvoice);
  assert.equal(result.redirected, true);
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0]).searchParams.get("order_id"), validInvoice.orderId);
});

test("rejects changed amount or currency returned by the server", async () => {
  const location = { assign() { assert.fail("must not redirect"); } };
  const redirect = createPaymentRedirector({
    location,
    enabled: true,
    verifyOrder: async () => ({ ...verifiedOrder, amountMinor: 999 })
  });
  await assert.rejects(redirect(validInvoice), /amount or currency changed/);
});

test("rejects paid, expired, or otherwise ineligible orders", async () => {
  const redirect = createPaymentRedirector({
    location: { assign() { assert.fail("must not redirect"); } },
    enabled: true,
    verifyOrder: async () => ({ ...verifiedOrder, status: "paid" })
  });
  await assert.rejects(redirect(validInvoice), /not eligible/);
});

test("blocks rapid duplicate submissions while server verification is pending", async () => {
  let release;
  const verification = new Promise(resolve => { release = resolve; });
  const calls = [];
  const redirect = createPaymentRedirector({
    location: { assign(url) { calls.push(url); } },
    enabled: true,
    verifyOrder: async () => verification
  });

  const first = redirect(validInvoice);
  const second = await redirect(validInvoice);
  assert.equal(second.redirected, false);
  assert.equal(second.reason, "already_redirecting");

  release(verifiedOrder);
  const result = await first;
  assert.equal(result.redirected, true);
  assert.equal(calls.length, 1);
});

test("unlocks the redirector after a verification error", async () => {
  let attempt = 0;
  const calls = [];
  const redirect = createPaymentRedirector({
    location: { assign(url) { calls.push(url); } },
    enabled: true,
    verifyOrder: async () => {
      attempt += 1;
      if (attempt === 1) throw new Error("temporary verification failure");
      return verifiedOrder;
    }
  });
  await assert.rejects(redirect(validInvoice), /temporary verification failure/);
  const result = await redirect(validInvoice);
  assert.equal(result.redirected, true);
  assert.equal(calls.length, 1);
});

test("requires both a browser location and server verifier", () => {
  assert.throws(
    () => createPaymentRedirector({ location: null, verifyOrder: async () => verifiedOrder }),
    /location object/
  );
  assert.throws(
    () => createPaymentRedirector({ location: { assign() {} } }),
    /server-side order verification/
  );
});
