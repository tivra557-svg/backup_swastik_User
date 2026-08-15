import { decryptPayload, apiRequestData } from "../utils/crypto.js";
import { processGamedataMarkets, storeSportBoard } from "./sportsSettle.js";

/** After feed body: sports settle + board cache; casino settle. */
export async function afterFeedProxy(subpath, bodyBuf, reqBody) {
  try {
    const name = String(subpath || "")
      .split("?")[0]
      .replace(/^\/+/, "");
    if (
      name === "casino/alllist" ||
      name === "casino/tablelist" ||
      name === "get_casino_list" ||
      name === "get_casino_table_list" ||
      name === "tablist" ||
      name === "sports"
    ) {
      return;
    }
    const text = Buffer.isBuffer(bodyBuf)
      ? bodyBuf.toString("utf8")
      : String(bodyBuf || "");
    if (!text || text.length < 20) return;
    const outer = JSON.parse(text);
    if (!outer?.data || typeof outer.data !== "string") return;
    const inner = decryptPayload(outer.data);
    if (!inner) return;

    if (
      name === "gamedataPrivate" ||
      name === "gamedata" ||
      name.startsWith("gamedata")
    ) {
      if (Number(inner.status) !== 200) return;
      const markets = Array.isArray(inner.data) ? inner.data : null;
      if (!markets) return;
      const q = String(subpath || "");
      let etid = "";
      let gmid = "";
      const em = q.match(/[?&]etid=([^&]+)/i);
      const gm = q.match(/[?&]gmid=([^&]+)/i);
      if (em) etid = decodeURIComponent(em[1]);
      if (gm) gmid = decodeURIComponent(gm[1]);
      if ((!etid || !gmid) && reqBody && typeof reqBody === "object") {
        try {
          const data = apiRequestData(reqBody);
          etid = etid || String(data.etid || "");
          gmid = gmid || String(data.gmid || data.gameId || "");
        } catch {
          /* ignore */
        }
      }
      if (gmid) {
        storeSportBoard(gmid, etid || 4, markets);
        setImmediate(() => {
          processGamedataMarkets(markets, {
            gmid,
            etid: etid || 4,
          }).catch((e) => console.warn("[sports-settle]", e.message));
        });
      }
      return;
    }

    if (
      !name.includes("casino/data2") &&
      !name.includes("vcasino/data2") &&
      !name.includes("lastresults")
    ) {
      return;
    }

    const { maybeSettleFromCasinoProxy } = await import("./casinoSettle.js");
    await maybeSettleFromCasinoProxy(subpath, bodyBuf, reqBody);
  } catch (e) {
    if (process.env.DEBUG_SETTLE) console.warn("[afterFeed]", e.message);
  }
}
