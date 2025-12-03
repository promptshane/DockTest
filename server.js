import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import {
  loadPortfolioGmailEnv,
  listRecentEmails,
  fetchEmailHtml,
  fetchAttachmentBuffer,
} from "./gmail.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 4000;
const DOC_RAPTOR_API_KEY = "YOUR_API_KEY_HERE";
const DOC_RAPTOR_ENDPOINT = "https://docraptor.com/docs";

loadPortfolioGmailEnv();

const app = express();
app.use(express.json({ limit: "5mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use((req, res, next) => {
  if (req.path.startsWith("/api/")) {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate");
    res.set("Pragma", "no-cache");
    res.set("Expires", "0");
  }
  next();
});

async function renderPdfWithDocRaptor(html, filename) {
  const payload = {
    test: true,
    document_type: "pdf",
    document_content: html,
    name: filename,
  };

  const response = await fetch(DOC_RAPTOR_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${DOC_RAPTOR_API_KEY}:`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`DocRaptor error ${response.status}: ${text.slice(0, 300)}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  return buffer;
}

app.get("/api/emails", async (req, res) => {
  try {
    const limitRaw = Number(req.query.limit);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 50) : 20;
    const emails = await listRecentEmails(limit);
    res.json({ ok: true, emails });
  } catch (err) {
    console.error("Failed to load Gmail messages", err);
    res.status(500).json({ ok: false, error: err.message || "Failed to load emails" });
  }
});

async function handleConvert(itemPayload, res) {
  const { itemId, messageId, type, attachmentId, filename, subject } = itemPayload || {};
  if (!itemId || !messageId) {
    res.status(400).json({ ok: false, error: "Missing item payload" });
    return;
  }

  try {
    if (type === "attachment") {
      if (!attachmentId) {
        res.status(400).json({ ok: false, error: "Missing attachmentId for attachment item" });
        return;
      }
      const buffer = await fetchAttachmentBuffer(messageId, attachmentId);
      const safeName = filename || `attachment-${messageId}.pdf`;
      res.json({
        ok: true,
        filename: safeName,
        pdfBase64: buffer.toString("base64"),
        subject: subject || "",
        via: "attachment",
      });
      return;
    }

    // Body conversion path
    const email = await fetchEmailHtml(messageId);
    const downloadName = `${email.filename.replace(/\.pdf$/i, "")}-${Date.now()}.pdf`;
    const pdf = await renderPdfWithDocRaptor(email.html, downloadName);
    res.json({
      ok: true,
      filename: downloadName,
      pdfBase64: pdf.toString("base64"),
      subject: email.subject,
      via: "docraptor",
      quality: email.qualityMeta?.quality || "good",
      qualityReason: email.qualityMeta?.reason || null,
    });
  } catch (err) {
    console.error("Failed to convert email", err);
    res.status(500).json({ ok: false, error: err.message || "Conversion failed" });
  }
}

app.post("/api/convert", async (req, res) => {
  const { item } = req.body || {};
  await handleConvert(item, res);
});

// Backward compatibility: support POST /api/convert/:id for body conversion only.
app.post("/api/convert/:id", async (req, res) => {
  const { id } = req.params;
  const item = { itemId: `body:${id}`, messageId: id, type: "body" };
  await handleConvert(item, res);
});

app.listen(PORT, () => {
  console.log(`DocTest running at http://localhost:${PORT}`);
});
