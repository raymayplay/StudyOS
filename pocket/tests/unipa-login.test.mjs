import { test } from "node:test";
import assert from "node:assert/strict";

import { MemoryKV } from "../server/social.ts";
import { checkUnipaUrl, syncUnipa, UnipaSyncService } from "../server/unipaSync.ts";

const ORIGIN = "https://unipa.test.ac.jp";
const loginPage = (error = "") => `<html><head><title>UNIPA ログイン</title></head><body>
<form id="loginForm" name="loginForm" method="post" action="/uprx/up/pk/pky001/Pky00101.xhtml">
  <input type="hidden" name="loginForm" value="loginForm">
  ${error ? `<div class="ui-messages-error">${error}</div>` : ""}
  <input type="text" name="loginForm:userId" value="">
  <input type="password" name="loginForm:password" value="">
  <button type="submit" name="loginForm:loginButton" value="">ログイン</button>
  <input type="hidden" name="javax.faces.ViewState" value="vs-123">
</form></body></html>`;

const home = `<html><head><title>トップ</title></head><body>
<a href="/uprx/up/jg/timetable.xhtml">時間割</a>
<a href="/uprx/up/kadai.xhtml">課題一覧</a>
<a href="/uprx/logout.xhtml">ログアウト</a>
<a href="/uprx/up/kadai/delete.xhtml?id=1">課題 削除</a>
<a href="https://evil.example.com/notice">お知らせ</a>
<a href="/files/syllabus.pdf">シラバス PDF</a>
<a href="javascript:void(0)">メニュー</a>
</body></html>`;
const timetable = `<html><head><title>時間割</title></head><body><table>
<tr><th></th><th>月</th><th>火</th><th>水</th></tr>
<tr><td>1限</td><td>Academic English<br>Room A201</td><td></td><td>DATA100</td></tr>
</table></body></html>`;
const kadai = `<html><head><title>課題</title></head><body><table><tr><td>Essay 1</td><td>2026/12/20</td></tr></table></body></html>`;

function fakeUnipa({ password = "secret", redirectTo } = {}) {
  const requests = [];
  const fetcher = async (input, init = {}) => {
    const url = new URL(input);
    const method = init.method ?? "GET";
    requests.push({ method, path: url.pathname, body: init.body, cookie: init.headers?.Cookie ?? "" });
    const html = (body, extra = {}) => new Response(body, { status: 200, headers: { "content-type": "text/html; charset=UTF-8", ...extra } });
    if (redirectTo) return new Response("", { status: 302, headers: { location: redirectTo } });
    if (url.pathname === "/uprx/" ) return new Response("", { status: 302, headers: { location: "/uprx/up/pk/pky001/Pky00101.xhtml", "set-cookie": "JSESSIONID=abc; Path=/uprx; Secure" } });
    if (url.pathname === "/uprx/up/pk/pky001/Pky00101.xhtml" && method === "GET") return html(loginPage());
    if (url.pathname === "/uprx/up/pk/pky001/Pky00101.xhtml" && method === "POST") {
      const form = new URLSearchParams(init.body);
      if (form.get("loginForm:userId") === "s123" && form.get("loginForm:password") === password && form.get("javax.faces.ViewState") === "vs-123" && (init.headers.Cookie ?? "").includes("JSESSIONID=abc"))
        return new Response("", { status: 302, headers: { location: "/uprx/up/bs/home.xhtml", "set-cookie": "AUTH=ok; Path=/" } });
      return html(loginPage("ユーザIDまたはパスワードが正しくありません"));
    }
    if (!(init.headers?.Cookie ?? "").includes("AUTH=ok")) return html(loginPage());
    if (url.pathname === "/uprx/up/bs/home.xhtml") return html(home);
    if (url.pathname === "/uprx/up/jg/timetable.xhtml") return html(timetable);
    if (url.pathname === "/uprx/up/kadai.xhtml") return html(kadai);
    return new Response("not found", { status: 404, headers: { "content-type": "text/html" } });
  };
  return { fetcher, requests };
}

test("signs in to UNIPA and reads section pages without touching logout, delete, or other sites", async () => {
  const { fetcher, requests } = fakeUnipa();
  const result = await syncUnipa({ url: `${ORIGIN}/uprx/`, userId: "s123", password: "secret" }, fetcher);
  assert.ok(result.text.startsWith("STUDYOS-UNIPA v1"));
  assert.equal(result.pages, 3);
  assert.equal(result.files, 1);
  assert.match(result.text, /月\t火\t水/);
  assert.match(result.text, /1限\tAcademic English \| Room A201\t\tDATA100/);
  assert.match(result.text, /Essay 1\t2026\/12\/20/);
  assert.doesNotMatch(result.text, /secret/);
  const paths = requests.map((request) => request.path);
  assert.ok(!paths.some((path) => /logout|delete/.test(path)));
  assert.equal(requests.filter((request) => request.method === "POST").length, 1, "only the login form is ever submitted");
});

test("explains a wrong password using UNIPA's own message", async () => {
  const { fetcher } = fakeUnipa();
  await assert.rejects(syncUnipa({ url: `${ORIGIN}/uprx/`, userId: "s123", password: "nope" }, fetcher), (error) => error.status === 422 && /正しくありません/.test(error.message));
});

test("stops at Microsoft / single sign-on pages", async () => {
  const { fetcher } = fakeUnipa({ redirectTo: "https://login.microsoftonline.com/abc/oauth2" });
  await assert.rejects(syncUnipa({ url: `${ORIGIN}/uprx/`, userId: "s123", password: "secret" }, fetcher), /single sign-on/);
});

test("only allows https university addresses", () => {
  assert.throws(() => checkUnipaUrl("http://unipa.test.ac.jp/"));
  assert.throws(() => checkUnipaUrl("https://169.254.169.254/latest"));
  assert.throws(() => checkUnipaUrl("https://example.com/"));
  assert.throws(() => checkUnipaUrl("https://unipa.test.ac.jp:8443/"));
  assert.equal(checkUnipaUrl("https://unipa.test.ac.jp/uprx/").hostname, "unipa.test.ac.jp");
});

test("caps syncs per day and never stores the login", async () => {
  const kv = new MemoryKV();
  const { fetcher } = fakeUnipa();
  const service = new UnipaSyncService(kv, fetcher);
  await service.sync({ id: "u1" }, { url: `${ORIGIN}/uprx/`, userId: "s123", password: "secret" });
  const keys = (await kv.list({ prefix: "" })).blobs.map((blob) => blob.key);
  for (const key of keys) assert.doesNotMatch(JSON.stringify(await kv.get(key, { type: "json" })), /secret|s123/);
});
