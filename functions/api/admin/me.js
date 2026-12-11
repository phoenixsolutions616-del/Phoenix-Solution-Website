import { json } from "../../_lib/util.js";
export async function onRequestGet({ data }) {
  return json(200, { ok: true, email: data.admin.email });
}
