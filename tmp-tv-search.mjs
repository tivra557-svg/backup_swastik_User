import fs from "fs";
const s = fs.readFileSync(
  "c:/Users/adity/Downloads/scrape2/winjet-mern/apps/web/public/static/js/spa-main-bundle.js",
  "utf8"
);
for (const t of [
  "mediaplayer",
  "newmediaplayer",
  "gettv",
  "A.data.url",
  "launchother",
]) {
  let i = s.indexOf(t);
  if (i >= 0) console.log("---", t, s.slice(i - 120, i + 280));
}
