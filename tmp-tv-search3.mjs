import fs from "fs";
const s = fs.readFileSync(
  "c:/Users/adity/Downloads/scrape2/winjet-mern/apps/web/public/static/js/spa-main-bundle.js",
  "utf8"
);
let idx = 0;
let n = 0;
while ((idx = s.indexOf("bA", idx)) >= 0 && n < 30) {
  const slice = s.slice(idx - 30, idx + 80);
  if (slice.includes("iframe") || slice.includes("src") || slice.includes("RA")) {
    console.log("---", n, slice);
  }
  idx++;
  n++;
}
