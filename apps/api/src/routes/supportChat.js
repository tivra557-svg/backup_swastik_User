import { Router } from "express";
import {
  supportChatMessages,
  supportChatRead,
  supportChatSend,
  supportChatThread,
} from "../services/supportChat.js";

const router = Router();

function tokenFrom(req) {
  const auth = req.headers.authorization || "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  if (req.cookies?.auth_token) return String(req.cookies.auth_token);
  if (req.cookies?.g_token) return String(req.cookies.g_token);
  if (req.cookies?.token) return String(req.cookies.token);
  return "";
}

function sendPlain(res, payload) {
  return res
    .status(200)
    .set("Cache-Control", "no-store")
    .type("json")
    .send(JSON.stringify(payload));
}

router.options(["/thread", "/messages", "/send", "/read"], (_req, res) =>
  res.status(204).end()
);

router.get("/thread", async (req, res) => {
  const out = await supportChatThread(tokenFrom(req));
  return sendPlain(res, out);
});

router.get("/messages", async (req, res) => {
  const after = req.query.after_id || req.query.afterId || 0;
  const out = await supportChatMessages(tokenFrom(req), after);
  return sendPlain(res, out);
});

router.post("/send", async (req, res) => {
  const out = await supportChatSend(tokenFrom(req), req.body || {});
  return sendPlain(res, out);
});

router.post("/read", async (req, res) => {
  const out = await supportChatRead(tokenFrom(req));
  return sendPlain(res, out);
});

export default router;
