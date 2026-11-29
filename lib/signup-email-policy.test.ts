import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canonicalSignupEmail,
  isExtraDisposableDomain,
  isReservedEmailDomain,
  isTrustedMailDomain,
  parseSignupEmail,
  smtpRejectsRecipient,
} from "./signup-email-policy";

describe("signup email policy", () => {
  it("folds Gmail dots, plus tags, and googlemail.com into one mailbox", () => {
    assert.equal(canonicalSignupEmail("J.Doe+spam@googlemail.com"), "jdoe@gmail.com");
    assert.equal(canonicalSignupEmail("jdoe@gmail.com"), "jdoe@gmail.com");
    assert.equal(canonicalSignupEmail("owner+booth1@salon.com"), "owner@salon.com");
  });

  it("keeps dots on non-Gmail addresses", () => {
    assert.equal(canonicalSignupEmail("a.b@outlook.com"), "a.b@outlook.com");
  });

  it("rejects documentation and special-use domains", () => {
    assert.equal(parseSignupEmail("person@example.com").ok, false);
    assert.equal(parseSignupEmail("person@docs.example.org").ok, false);
    assert.equal(parseSignupEmail("person@shop.test").ok, false);
    assert.equal(parseSignupEmail("person@localhost").ok, false);
    assert.equal(isReservedEmailDomain("example.net"), true);
  });

  it("rejects placeholder and fake inboxes before a verification email is sent", () => {
    const fake = parseSignupEmail("jnlo.sdoige@email.com");
    assert.equal(fake.ok, false);
    if (!fake.ok) assert.equal(fake.code, "RESERVED_EMAIL");
    assert.equal(parseSignupEmail("owner@testdomain.com").ok, false);
    assert.equal(parseSignupEmail("owner@salon.tk").ok, false);
    assert.equal(isReservedEmailDomain("email.com"), true);
  });

  it("rejects disposable hosts and their subdomains", () => {
    const yop = parseSignupEmail("a@mail.yopmail.com");
    assert.equal(yop.ok, false);
    if (!yop.ok) assert.equal(yop.code, "DISPOSABLE_EMAIL");
    assert.equal(isExtraDisposableDomain("guerrillamail.com"), true);
  });

  it("allows a normal salon inbox", () => {
    const parsed = parseSignupEmail("Owner@GlamourStudio.com");
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.email, "owner@glamourstudio.com");
      assert.equal(parsed.domain, "glamourstudio.com");
    }
  });

  it("treats major inboxes as trusted and leaves custom domains capped", () => {
    assert.equal(isTrustedMailDomain("gmx.com"), true);
    assert.equal(isTrustedMailDomain("gmail.com"), true);
    assert.equal(isTrustedMailDomain("spam-catch-all.example"), false);
  });

  it("recognizes SMTP recipient rejects, including the RFC 2606 wording", () => {
    assert.equal(
      smtpRejectsRecipient(
        "554 5.7.1 Recipient domain is reserved for documentation (RFC 2606) and cannot receive email",
      ),
      true,
    );
    assert.equal(smtpRejectsRecipient("450 4.2.0 mailbox busy, try again"), false);
  });

  it("rejects a plus-only local part", () => {
    const parsed = parseSignupEmail("+tag@gmail.com");
    assert.equal(parsed.ok, false);
  });
});
