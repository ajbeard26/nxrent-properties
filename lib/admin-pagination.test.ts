import assert from "node:assert/strict";
import test from "node:test";
import { adminPageMeta, parseAdminPage } from "./admin-pagination";

test("parseAdminPage applies defaults and computes skip", () => {
  assert.deepEqual(parseAdminPage(new URLSearchParams("page=3&pageSize=25")), {
    page: 3,
    pageSize: 25,
    skip: 50,
  });
});

test("parseAdminPage rejects invalid values and caps page size", () => {
  assert.deepEqual(parseAdminPage(new URLSearchParams("page=-2&pageSize=999")), {
    page: 1,
    pageSize: 100,
    skip: 0,
  });
});

test("adminPageMeta clamps an empty or out-of-range page", () => {
  assert.deepEqual(adminPageMeta(41, { page: 9, pageSize: 20, skip: 160 }), {
    page: 3,
    pageSize: 20,
    total: 41,
    totalPages: 3,
    rangeStart: 41,
    rangeEnd: 41,
  });
  assert.deepEqual(adminPageMeta(0, { page: 4, pageSize: 20, skip: 60 }), {
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 1,
    rangeStart: 0,
    rangeEnd: 0,
  });
});
