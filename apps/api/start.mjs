/**
 * Production entry — defaults NODE_ENV=production unless already set.
 * Dev continues to use: npm run dev → node --watch src/index.js
 */
process.env.NODE_ENV = process.env.NODE_ENV || "production";
await import("./src/index.js");
