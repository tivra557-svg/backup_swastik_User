import { decryptPayload } from "./src/utils/crypto.js";

async function post(name) {
  const r = await fetch(
    `http://127.0.0.1:4960/api/front/${name}?etid=4&gmid=662408682`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }
  );
  const j = await r.json();
  const inner = typeof j.data === "string" ? decryptPayload(j.data) : j;
  const row = Array.isArray(inner?.data) ? inner.data[0] : null;
  console.log(
    name,
    JSON.stringify(
      {
        n: Array.isArray(inner?.data) ? inner.data.length : null,
        tv: row?.tv,
        gtv: row?.gtv,
        scard: row?.scard,
        ename: row?.ename,
        cname: row?.cname,
        mname: row?.mname,
        hasSection: Array.isArray(row?.section),
      },
      null,
      0
    )
  );
}

await fetch("http://127.0.0.1:4960/api/front/highlighthomePrivate?etid=4", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: "{}",
}).catch(() => null);

await post("gamedetailPrivate");
await post("gamedetailPrivate");
await post("gamedataPrivate");
