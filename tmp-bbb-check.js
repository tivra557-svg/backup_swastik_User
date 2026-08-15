const http = require("http");
const fs = require("fs");
eval(fs.readFileSync("apps/web/public/static/js/crypto-js.min.js", "utf8"));
const KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
const body = JSON.stringify({ gmid: "919222418", etid: 4 });
const req = http.request(
  {
    hostname: "127.0.0.1",
    port: 4961,
    path: "/api/front/gamedataPrivate",
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
    },
  },
  (res) => {
    let d = "";
    res.on("data", (c) => (d += c));
    res.on("end", () => {
      try {
        const o = JSON.parse(d);
        const txt = CryptoJS.AES.decrypt(o.data, KEY).toString(CryptoJS.enc.Utf8);
        const inner = JSON.parse(txt);
        const markets = Array.isArray(inner.data) ? inner.data : [];
        console.log("markets", markets.length, "status", inner.status);
        let any = 0;
        for (const m of markets) {
          const mname = String(m.mname || "");
          const gtype = String(m.gtype || "");
          if (
            !/ball/i.test(mname) &&
            !/ball/i.test(gtype) &&
            mname.toLowerCase() !== "ball by ball"
          ) {
            continue;
          }
          any++;
          const secs = m.section || m.s || [];
          console.log(
            "---",
            mname,
            "gtype=" + gtype,
            "mid=" + m.mid,
            "mgstatus=" + m.gstatus,
            "mgscode=" + m.gscode,
            "secs=" + secs.length
          );
          for (const s of secs) {
            console.log(
              " ",
              s.nat,
              "gstatus=" + (s.gstatus || s.status || ""),
              "gscode=" + s.gscode
            );
          }
        }
        if (!any) {
          console.log("no ball markets; sample mnames:");
          markets.slice(0, 25).forEach((m) =>
            console.log(" ", m.mname, m.gtype, m.gstatus, m.gscode)
          );
        }
      } catch (e) {
        console.log("err", e.message);
        console.log(d.slice(0, 400));
      }
    });
  }
);
req.on("error", (e) => console.error(e));
req.write(body);
req.end();
