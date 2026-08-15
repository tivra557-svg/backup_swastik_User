import { decryptPayload } from "./apps/api/src/utils/crypto.js";

async function hit(path, body) {
  const t0 = Date.now();
  const url =
    "http://127.0.0.1:4960/api/front/" +
    path +
    "?etid=4&gmid=482351020";
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  const inner = typeof j.data === "string" ? decryptPayload(j.data) : j;
  const data = inner?.data;
  let shape = typeof data;
  if (Array.isArray(data)) shape = "arr:" + data.length;
  console.log(
    path,
    Date.now() - t0 + "ms",
    "st=" + inner?.status,
    shape,
    inner?.msg || ""
  );
  if (Array.isArray(data) && data[0])
    console.log("  sample", JSON.stringify(data[0]).slice(0, 120));
}

await hit("gamedataPrivate", { etid: 4, gmid: "482351020" });
await hit("gamedetailPrivate", { etid: 4, gmid: "482351020" });
await hit("gamedata", { etid: 4, gmid: "482351020" });
await hit("gamedetail", { etid: 4, gmid: "482351020" });
await hit("gettv", { etid: 4, gmid: "482351020" });
