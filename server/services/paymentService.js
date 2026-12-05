const crypto = require("node:crypto");
const { createHttpError } = require("../middleware/errorHandler");
const { validatePaymentMethod } = require("../utils/validators");

const FORBIDDEN_CREDENTIAL_FIELDS = ["cardNumber", "cvv", "pin", "upiPin", "bankPassword", "otp"];

/**
 * Verifies simulated demo payment on the server.
 * Never accepts or stores real card numbers, CVVs, banking passwords, or UPI credentials.
 */
function processSimulatedPayment({
  paymentMethod,
  amountInr,
  simulateFailure = false,
  simulateOutcome = "SUCCESS",
  extraPayload = {}
}) {
  const cleanMethod = validatePaymentMethod(paymentMethod);

  for (const field of FORBIDDEN_CREDENTIAL_FIELDS) {
    if (extraPayload && Object.prototype.hasOwnProperty.call(extraPayload, field)) {
      throw createHttpError(
        400,
        "Demo payment does not accept real card numbers, CVVs, PINs, or banking credentials.",
        "REAL_PAYMENT_CREDENTIALS_NOT_ACCEPTED"
      );
    }
  }

  const normalizedOutcome = String(simulateOutcome || "SUCCESS").trim().toUpperCase();
  if (simulateFailure === true || normalizedOutcome === "FAIL" || normalizedOutcome === "FAILED") {
    return {
      paymentStatus: "FAILED",
      paymentMethod: cleanMethod,
      paymentRef: null,
      paymentModeLabel: "SIMULATED_DEMO",
      paidAt: null,
      amountInr
    };
  }

  return {
    paymentStatus: "SUCCESS",
    paymentMethod: cleanMethod,
    paymentRef: `SIM-${cleanMethod}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
    paymentModeLabel: "SIMULATED_DEMO",
    paidAt: new Date(),
    amountInr
  };
}

module.exports = {
  processSimulatedPayment
};
