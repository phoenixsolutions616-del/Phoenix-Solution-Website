import { json, sessionCookie } from "../../_lib/util.js";
export async function onRequestPost() {
  return json(200, { ok: true }, { "Set-Cookie": sessionCookie("", 0) });
}
