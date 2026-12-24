import { generateKeyPairSync, createSign } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { verifyPaddleSignature, signPaddle } = await import("@/server/billing/providers/paddle");
const { verifyBogSignature } = await import("@/server/billing/providers/bog");
const { SignatureError, minorUnits } = await import("@/server/billing/providers/types");

describe("payment webhook signatures", () => {
  const body = JSON.stringify({ event_id: "evt_1", event_type: "transaction.completed" });

  it("Paddle: HMAC-SHA256 over ts:body with the destination secret, within 5 minutes", () => {
    const secret = "pdl_ntfset_test";
    const header = signPaddle(body, secret);
    expect(() => verifyPaddleSignature(body, header, secret)).not.toThrow();
    // Several h1 values during secret rotation: any one may match.
    const ts = header.split(";")[0];
    expect(() =>
      verifyPaddleSignature(body, `${ts};h1=${"0".repeat(64)};${header.split(";")[1]}`, secret),
    ).not.toThrow();
    expect(() => verifyPaddleSignature(body, header, "other")).toThrow(SignatureError);
    expect(() => verifyPaddleSignature(`${body} `, header, secret)).toThrow(SignatureError);
    expect(() => verifyPaddleSignature(body, null, secret)).toThrow(SignatureError);
    expect(() => verifyPaddleSignature(body, "garbage", secret)).toThrow(SignatureError);
    const old = signPaddle(body, secret, Math.floor(Date.now() / 1000) - 600);
    expect(() => verifyPaddleSignature(body, old, secret)).toThrow("stale_signature");
  });

  it("Bank of Georgia: SHA256withRSA over the raw body with the bank's public key", () => {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
    const sig = createSign("RSA-SHA256").update(body).sign(privateKey, "base64");
    expect(() => verifyBogSignature(body, sig, pem)).not.toThrow();
    // Keys pasted into env vars with literal \n still work.
    expect(() => verifyBogSignature(body, sig, pem.replace(/\n/g, "\\n"))).not.toThrow();
    expect(() => verifyBogSignature(body.replace("evt_1", "evt_2"), sig, pem)).toThrow(SignatureError);
    expect(() => verifyBogSignature(body, null, pem)).toThrow(SignatureError);
    expect(() => verifyBogSignature(body, sig, "not a key")).toThrow(SignatureError);
  });

  it("amounts go to providers in minor units", () => {
    expect(minorUnits(39)).toBe("3900");
    expect(minorUnits(18.5)).toBe("1850");
    expect(minorUnits(0.1 + 0.2)).toBe("30");
  });
});
