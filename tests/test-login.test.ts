import assert from "node:assert/strict";
import test from "node:test";
import {
  checkTestLogin,
  isTestPersonaEmail,
  passwordMatches,
  resetTestLoginLimits,
  testLoginDomain,
  testLoginEnabled,
} from "../src/lib/test-login";

const good = { APP_ENV: "staging", TEST_LOGIN_ENABLED: "true", TEST_LOGIN_PASSWORD: "a-long-test-password" };

test("test sign-in is on only for the test site, with the flag and a long enough password", () => {
  assert.equal(testLoginEnabled(good), true);
  assert.equal(testLoginEnabled({ ...good, APP_ENV: undefined }), false, "live site");
  assert.equal(testLoginEnabled({ ...good, APP_ENV: "production" }), false);
  assert.equal(testLoginEnabled({ ...good, TEST_LOGIN_ENABLED: "false" }), false);
  assert.equal(testLoginEnabled({ ...good, TEST_LOGIN_ENABLED: undefined }), false);
  assert.equal(testLoginEnabled({ ...good, TEST_LOGIN_PASSWORD: "short" }), false);
  assert.equal(testLoginEnabled({ ...good, TEST_LOGIN_PASSWORD: undefined }), false);
});

test("only addresses in the test domain can use it, so a real person can never be signed in this way", () => {
  assert.equal(testLoginDomain({}), "doa.test");
  assert.equal(testLoginDomain({ TEST_LOGIN_DOMAIN: "@Example.Test" }), "example.test");
  assert.equal(isTestPersonaEmail("ceo@doa.test", {}), true);
  assert.equal(isTestPersonaEmail("CEO@DOA.TEST", {}), true);
  assert.equal(isTestPersonaEmail("ceo@qnulabs.com", {}), false);
  assert.equal(isTestPersonaEmail("ceo@doa.test.qnulabs.com", {}), false);
  assert.equal(isTestPersonaEmail("x@evil-doa.test", {}), false);
});

test("the password is compared exactly", () => {
  assert.equal(passwordMatches("a-long-test-password", good), true);
  assert.equal(passwordMatches("a-long-test-passwor", good), false);
  assert.equal(passwordMatches("A-LONG-TEST-PASSWORD", good), false);
  assert.equal(passwordMatches("", good), false);
  assert.equal(passwordMatches("anything", {}), false);
});

test("a correct test sign-in works; a real address, a wrong password or a live site never does", () => {
  resetTestLoginLimits();
  assert.equal(checkTestLogin("ceo@doa.test", "a-long-test-password", good), true);
  assert.equal(checkTestLogin("ceo@qnulabs.com", "a-long-test-password", good), false, "right password, real address");
  assert.equal(checkTestLogin("ceo@doa.test", "wrong", good), false);
  assert.equal(checkTestLogin("ceo@doa.test", "a-long-test-password", { ...good, APP_ENV: undefined }), false, "live site");
});

test("repeated wrong passwords lock that person out for a while, even with the right password", () => {
  resetTestLoginLimits();
  const t0 = 1_000_000;
  for (let i = 0; i < 5; i++) assert.equal(checkTestLogin("cfo@doa.test", "bad", good, t0 + i), false);
  assert.equal(checkTestLogin("cfo@doa.test", "a-long-test-password", good, t0 + 10), false, "locked");
  assert.equal(checkTestLogin("ceo@doa.test", "a-long-test-password", good, t0 + 10), true, "someone else is unaffected");
  assert.equal(checkTestLogin("cfo@doa.test", "a-long-test-password", good, t0 + 11 * 60 * 1000), true, "unlocked after 10 minutes");
});
