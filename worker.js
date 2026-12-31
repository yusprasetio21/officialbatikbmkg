/* =========================================================
   CLOUDFLARE WORKER — upload foto bukti bayar ke Google Drive
   Endpoint: POST {UPLOAD_URL}  (multipart/form-data: file, prefix, secret)
   Balas JSON: { url: "https://drive.google.com/uc?id=..." }

   Cara pakai singkat:
   1. Buat Google Cloud project → enable "Google Drive API" → buat Service Account
      → unduh JSON key-nya → ambil client_email & private_key
   2. Buat folder Drive → share ke email service account sebagai Editor
   3. Deploy worker ini (wrangler deploy) lalu set secret:
        wrangler secret put GOOGLE_PRIVATE_KEY   (tempel isi private_key, biarkan \n)
        wrangler secret put DRIVE_FOLDER_ID
        wrangler secret put GOOGLE_CLIENT_EMAIL
        wrangler secret put UPLOAD_SECRET        (sama dengan SECRET di config.js)
   ========================================================= */

export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, cors);

    try {
      const form = await request.formData();
      const file = form.get("file");
      const secret = form.get("secret");
      if (!file) return json({ error: "File tidak ada." }, 400, cors);
      if (env.UPLOAD_SECRET && secret !== env.UPLOAD_SECRET) {
        return json({ error: "Secret salah." }, 403, cors);
      }
      if (file.size > 5 * 1024 * 1024) return json({ error: "Maksimal 5 MB." }, 400, cors);

      const token = await getAccessToken(env);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const name = "bukti_" + Date.now() + "_" + (file.name || "bukti.jpg").replace(/[^a-zA-Z0-9._-]/g, "_");

      const boundary = "----BatikBoundary" + Date.now();
      const meta = JSON.stringify({
        name,
        parents: env.DRIVE_FOLDER_ID ? [env.DRIVE_FOLDER_ID] : undefined,
      });
      const body =
        "--" + boundary + "\r\n" +
        "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
        meta + "\r\n" +
        "--" + boundary + "\r\n" +
        "Content-Type: " + (file.type || "application/octet-stream") + "\r\n\r\n";
      const bodyBytes = concat(new TextEncoder().encode(body), bytes,
        new TextEncoder().encode("\r\n--" + boundary + "--\r\n"));

      const up = await fetch(
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink",
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": "multipart/related; boundary=" + boundary,
          },
          body: bodyBytes,
        }
      );
      const out = await up.json();
      if (!up.ok) return json({ error: out.error?.message || "Upload ke Drive gagal" }, 500, cors);

      // izinkan siapa saja yang punya link melihat file
      await fetch("https://www.googleapis.com/drive/v3/files/" + out.id + "/permissions", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ role: "reader", type: "anyone" }),
      });

      return json({ url: "https://drive.google.com/uc?id=" + out.id, id: out.id }, 200, cors);
    } catch (e) {
      return json({ error: String(e.message || e) }, 500, cors);
    }
  },
};

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { ...(cors || {}), "Content-Type": "application/json" },
  });
}

function concat(a, b, c) {
  const out = new Uint8Array(a.length + b.length + c.length);
  out.set(a, 0); out.set(b, a.length); out.set(c, a.length + b.length);
  return out;
}

async function getAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url({ alg: "RS256", typ: "JWT" });
  const claim = b64url({
    iss: env.GOOGLE_CLIENT_EMAIL,
    scope: "https://www.googleapis.com/auth/drive.file",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  });
  const unsigned = header + "." + claim;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToBytes(env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n")),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const jwt = unsigned + "." + b64url(new Uint8Array(sig));

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=" + jwt,
  });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error_description || out.error || "Gagal token Google");
  return out.access_token;
}

function b64url(obj) {
  const s = typeof obj === "string" ? obj : JSON.stringify(obj);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToBytes(pem) {
  const b64 = pem.replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
