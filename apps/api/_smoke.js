import { decryptPayload, encryptPayload } from "./src/utils/crypto.js";

const health = await fetch("http://127.0.0.1:4960/api/health").then((r) =>
  r.json()
);
console.log("health", health);

const demoRes = await fetch("http://127.0.0.1:4960/api/front/demo-login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: "{}",
}).then((r) => r.json());
const demo = decryptPayload(demoRes.data);
console.log("demo", demo.status, demo.data?.uname, !!demo.data?.token, "bal", demo.data?.bal);
const tok = demo.data.token;

const ud = await fetch("http://127.0.0.1:4960/api/front/userdata", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: "Bearer " + tok,
  },
  body: "{}",
}).then((r) => r.json());
const ud2 = decryptPayload(ud.data);
console.log("userdata", ud2.status, ud2.data?.uname, ud2.data?.bal);

const cbBody = encryptPayload({ gtype: "1" });
const cb = await fetch("http://127.0.0.1:4960/api/front/currentbets", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: "Bearer " + tok,
  },
  body: JSON.stringify({ data: cbBody }),
}).then((r) => r.json());
const cb2 = decryptPayload(cb.data);
console.log(
  "currentbets",
  cb2.status,
  cb2.msg,
  Array.isArray(cb2.data) ? cb2.data.length : cb2.data
);

const bl = await fetch("http://127.0.0.1:4960/api/front/buttonlist", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: "Bearer " + tok,
  },
  body: "{}",
}).then((r) => r.json());
const bl2 = decryptPayload(bl.data);
console.log("buttonlist", bl2.status, bl2.data?.t1?.length, bl2.data?.t1?.[0]);

const loginBody = encryptPayload({
  username: "TEST001",
  password: "Test@123",
});
const lg = await fetch("http://127.0.0.1:4960/api/front/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ data: loginBody }),
}).then((r) => r.json());
const lg2 = decryptPayload(lg.data);
console.log("login TEST001", lg2.status, lg2.data?.uname, lg2.msg || "ok");

const homeRes = await fetch("http://127.0.0.1:4960/");
const homeText = await homeRes.text();
console.log("home", homeRes.status, homeText.length, homeText.includes("auth-persist-fix"));
