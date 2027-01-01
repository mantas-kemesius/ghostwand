import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
const root = mkdtempSync(join(tmpdir(), "ghostwand-link-"));
mkdirSync(join(root, "df/apps/reels"), { recursive: true }); writeFileSync(join(root, "df/apps/reels/package.json"), "{}");
process.env.GHOSTWAND_DATA = join(root, "data");
const { parseLink, isPrivate, kind, inner, accounts } = await import("../server/link.ts"), { links, isProduct, ownerOf } = await import("../shared/links.ts");
test("links in a sentence", () => {
  assert.deepEqual(links("An ad for bodly.app, like https://www.tiktok.com/@a/video/12?x=1. Made with next.js and logo.png, mail me@a.com"), ["https://bodly.app/", "https://www.tiktok.com/@a/video/12?x=1"]);
  assert.deepEqual(links("Nothing here. Really.Not a link e.g. this"), links("Nothing here. Really.Not a link e.g. this").filter((x) => !/e\.g/.test(x)));
  assert.ok(isProduct("https://bodly.app/")); assert.ok(isProduct("https://apps.apple.com/us/app/x/id12")); assert.ok(!isProduct("https://www.instagram.com/")); assert.ok(!isProduct("https://a.co/blog/ad"));
  const l = [{ name: "Bodly", link: "" }, { name: "X", link: "https://www.example.co/" }]; assert.equal(ownerOf("https://bodly.app/", l), l[0]); assert.equal(ownerOf("https://example.co/", l), l[1]); assert.equal(ownerOf("https://new.io/", l), undefined);
});
test("which logo can stand for the name", async () => {
  const brands = await import("../server/brands.ts"), png = (w: number, h: number, type: number) => { const b = Buffer.alloc(40); Buffer.from("89504e470d0a1a0a", "hex").copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); b[25] = type; return b; }, b = brands.save("", { name: "Marks" });
  brands.addPicture(b.id, "app-icon.png", png(512, 512, 6)); brands.addPicture(b.id, "logo-solid.png", png(500, 200, 2)); assert.equal(brands.wordmark(b.id), "");
  brands.addPicture(b.id, "logo-word.png", png(500, 200, 6)); assert.equal(brands.wordmark(b.id), "logo-word.png");
  assert.deepEqual(brands.shape(Buffer.from('<svg xmlns="x" viewBox="0 0 90 30">')), { w: 90, h: 30, clear: true });
});
test("the pages and accounts worth reading", () => {
  assert.deepEqual(inner(["https://a.co/", "https://a.co/privacy", "https://www.a.co/features", "https://a.co/pricing/", "https://a.co/pricing", "https://b.co/features"], new URL("https://a.co/")).map((x) => new URL(x).pathname.replace(/\/$/, "")), ["/features", "/pricing"]);
  assert.deepEqual(accounts(["https://twitter.com/intent/tweet?x", "https://x.com/acme", "https://www.instagram.com/acme/", "https://www.instagram.com/p/abc", "https://a.co/x"]), ["https://x.com/acme", "https://www.instagram.com/acme/"]);
});
test("links as people type them", () => { assert.equal(parseLink(" bodly.app ").href, "https://bodly.app/"); assert.equal(parseLink("http://a.co/x").href, "http://a.co/x"); for (const x of ["", "hello", "file:///etc/passwd", "javascript:alert(1)", "https://u:p@a.co"]) assert.throws(() => parseLink(x), x); });
test("private addresses are told apart", () => { for (const x of ["127.0.0.1", "10.1.2.3", "192.168.1.1", "172.20.0.1", "169.254.169.254", "::1", "fe80::1", "fd00::1", "::ffff:127.0.0.1"]) assert.ok(isPrivate(x), x); for (const x of ["8.8.8.8", "172.32.0.1", "2606:4700::1"]) assert.ok(!isPrivate(x), x); });
test("pictures are known by content", () => { assert.equal(kind(Buffer.from("89504e470d0a", "hex")), ".png"); assert.equal(kind(Buffer.from('<?xml version="1.0"?><svg xmlns="x">')), ".svg"); assert.equal(kind(Buffer.from("<html><svg>")), ""); });
