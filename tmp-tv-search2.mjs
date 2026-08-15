import fs from "fs";
const s = fs.readFileSync(
  "c:/Users/adity/Downloads/scrape2/winjet-mern/apps/web/public/static/js/spa-main-bundle.js",
  "utf8"
);
// Find iframe src assignment near gettv RA
const idx = s.indexOf("RA(A.data.url)");
console.log(s.slice(idx - 400, idx + 800));
