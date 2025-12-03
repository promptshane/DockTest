import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { google } from "googleapis";

const PORTFOLIO_ENV_PATH = path.join(
  process.env.HOME || "",
  "Desktop",
  "Projects",
  "portfolio-ui",
  ".env.local"
);
const PORTFOLIO_GMAIL_DIR = path.join(
  process.env.HOME || "",
  "Desktop",
  "Projects",
  "portfolio-ui",
  "data",
  "gmail"
);

let cachedOAuth = null;

export function loadPortfolioGmailEnv() {
  if (!fs.existsSync(PORTFOLIO_ENV_PATH)) {
    throw new Error(
      "Missing Gmail config: expected ~/Desktop/Projects/portfolio-ui/.env.local"
    );
  }
  const parsed = dotenv.parse(fs.readFileSync(PORTFOLIO_ENV_PATH, "utf-8"));
  const keys = [
    "GMAIL_CREDENTIALS_JSON",
    "GMAIL_TOKEN_JSON",
    "GMAIL_DIR",
    "GMAIL_CREDENTIALS_PATH",
    "GMAIL_TOKEN_PATH",
  ];
  for (const key of keys) {
    if (parsed[key] && !process.env[key]) {
      process.env[key] = parsed[key];
    }
  }
  if (!process.env.GMAIL_DIR && fs.existsSync(PORTFOLIO_GMAIL_DIR)) {
    process.env.GMAIL_DIR = PORTFOLIO_GMAIL_DIR;
  }
}

function resolvePaths() {
  const gmailDir =
    process.env.GMAIL_DIR ||
    path.join(process.cwd(), "data", "gmail");
  const credentialsPath =
    process.env.GMAIL_CREDENTIALS_PATH ||
    path.join(gmailDir, "credentials.json");
  const tokenPath =
    process.env.GMAIL_TOKEN_PATH ||
    path.join(gmailDir, "token.json");
  const credentialsJson = process.env.GMAIL_CREDENTIALS_JSON;
  const tokenJson = process.env.GMAIL_TOKEN_JSON;

  return {
    gmailDir,
    credentialsPath,
    tokenPath,
    credentialsJson,
    tokenJson,
  };
}

async function ensureGmailDir(dir) {
  await fs.promises.mkdir(dir, { recursive: true });
}

async function ensureFileFromEnv(envValue, targetPath) {
  if (!envValue) return false;
  try {
    await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.promises.writeFile(targetPath, envValue, "utf-8");
    return true;
  } catch (err) {
    console.warn(`Failed to write Gmail env file at ${targetPath}:`, err);
    return false;
  }
}

function extractCredentials(data) {
  if (!data) return null;
  if (data.installed) return data.installed;
  if (data.web) return data.web;
  if (data.client_id && data.client_secret) return data;
  return null;
}

async function loadOAuthClient() {
  const paths = resolvePaths();
  await ensureGmailDir(paths.gmailDir);

  const wroteCreds = await ensureFileFromEnv(
    paths.credentialsJson,
    paths.credentialsPath
  );
  const wroteToken = await ensureFileFromEnv(
    paths.tokenJson,
    paths.tokenPath
  );

  const source = wroteCreds || wroteToken ? "env" : "file";
  console.log("[gmail] using credentials", {
    source,
    credsPath: paths.credentialsPath,
    tokenPath: paths.tokenPath,
  });

  if (!fs.existsSync(paths.credentialsPath)) {
    throw new Error(
      "Missing Gmail credentials file. Set GMAIL_CREDENTIALS_PATH or GMAIL_CREDENTIALS_JSON."
    );
  }
  if (!fs.existsSync(paths.tokenPath)) {
    throw new Error(
      "Missing Gmail token file. Set GMAIL_TOKEN_PATH or GMAIL_TOKEN_JSON."
    );
  }

  const credentialsFile = JSON.parse(
    await fs.promises.readFile(paths.credentialsPath, "utf-8")
  );
  const credentials = extractCredentials(credentialsFile);
  if (!credentials?.client_id || !credentials.client_secret || !credentials.redirect_uris?.length) {
    throw new Error("Gmail credentials file is missing client_id/client_secret/redirect_uris.");
  }

  const token = JSON.parse(
    await fs.promises.readFile(paths.tokenPath, "utf-8")
  );

  const oAuth2Client = new google.auth.OAuth2(
    credentials.client_id,
    credentials.client_secret,
    credentials.redirect_uris[0]
  );
  oAuth2Client.setCredentials(token);
  oAuth2Client.on("tokens", async (tokens) => {
    if (!tokens) return;
    const merged = { ...token, ...tokens };
    try {
      await fs.promises.writeFile(
        paths.tokenPath,
        JSON.stringify(merged, null, 2),
        "utf-8"
      );
    } catch (err) {
      console.warn("Failed to persist refreshed Gmail token:", err);
    }
  });

  return oAuth2Client;
}

async function getGmailClient() {
  if (!cachedOAuth) {
    cachedOAuth = await loadOAuthClient();
  }
  return google.gmail({ version: "v1", auth: cachedOAuth });
}

function decodeBase64Url(data) {
  if (!data) return null;
  const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
  try {
    return Buffer.from(normalized, "base64");
  } catch {
    return null;
  }
}

function decodeBodyData(data) {
  const buffer = decodeBase64Url(data);
  return buffer ? buffer.toString("utf-8") : "";
}

function walkParts(part) {
  if (!part) return [];
  const out = [part];
  const children = part.parts || [];
  for (const child of children) {
    out.push(...walkParts(child));
  }
  return out;
}

function collectPdfAttachments(payload) {
  const parts = walkParts(payload);
  const attachments = [];
  for (const part of parts) {
    const filename = (part.filename || "").trim();
    const mime = (part.mimeType || "").toLowerCase();
    const attachmentId = part.body?.attachmentId;
    if (!filename && !attachmentId) continue;
    const isPdf =
      mime === "application/pdf" ||
      filename.toLowerCase().endsWith(".pdf");
    if (isPdf && attachmentId) {
      attachments.push({
        attachmentId,
        filename: filename || "attachment.pdf",
        mimeType: mime || "application/pdf",
      });
    }
  }
  return attachments;
}

function pickHeader(headers, name) {
  const lower = name.toLowerCase();
  return (
    headers.find((h) => (h.name || "").toLowerCase() === lower)?.value || ""
  );
}

function extractBodies(payload) {
  if (!payload) return { html: "", text: "" };
  const parts = walkParts(payload);
  let textPlain = null;
  let textHtml = null;

  for (const part of parts) {
    const mimeType = (part.mimeType || "").toLowerCase();
    const data = decodeBodyData(part.body?.data);
    if (!data) continue;

    if (mimeType === "text/html" && textHtml === null) {
      textHtml = data.trim();
    } else if (mimeType === "text/plain" && textPlain === null) {
      textPlain = data.trim();
    }
  }

  // Some messages store content directly on the payload.
  if (!textHtml && !textPlain && payload.body?.data) {
    const inline = decodeBodyData(payload.body.data).trim();
    if ((payload.mimeType || "").toLowerCase() === "text/html") {
      textHtml = inline;
    } else {
      textPlain = inline;
    }
  }

  return { html: textHtml || "", text: textPlain || "" };
}

function wrapPlainText(text) {
  const safe = (text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const withBreaks = safe.replace(/\r?\n/g, "<br>");
  return `<html><body>${withBreaks}</body></html>`;
}

function safeFilename(name, fallback) {
  const base = name && name.trim().length > 0 ? name : fallback;
  return (base.replace(/[^\w.\-]+/g, "_").slice(0, 200) || fallback).trim();
}

const QUOTED_CLASS_PATTERN = /(gmail_quote|gmail_attr)/i;
const FORWARD_MARKER_RE = /-{2,}\s*forwarded message\s*-{2,}/i;
const FORWARD_REFERENCES = ["from:", "date:", "subject:", "to:"];
const FYI_TRIGGER_RE = /^(fyi|fw|fwd|cc|ok|thanks|thx|see below|see attached)[.! ]*$/i;

function removeQuotedSections(html) {
  let cleaned = html;
  cleaned = cleaned.replace(/<head[\s\S]*?<\/head>/gi, " ");
  cleaned = cleaned.replace(/<script[\s\S]*?<\/script>/gi, " ");
  cleaned = cleaned.replace(/<style[\s\S]*?<\/style>/gi, " ");
  cleaned = cleaned.replace(/<blockquote[^>]*>[\s\S]*?<\/blockquote>/gi, " ");
  const classBlockRe = new RegExp(
    `<[^>]*class=["'][^"']*(${QUOTED_CLASS_PATTERN.source})[^"']*["'][^>]*>[\\s\\S]*?<\\/[^>]+>`,
    "gi"
  );
  cleaned = cleaned.replace(classBlockRe, " ");
  return cleaned;
}

function convertHtmlToText(html) {
  let text = removeQuotedSections(html);
  text = text.replace(/<\/?(p|div|tr|li|ul|ol)[^>]*>/gi, "\n");
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<\/?[^>]+>/g, " ");
  text = text.replace(/&nbsp;/gi, " ");
  text = text.replace(/&amp;/gi, "&");
  text = text.replace(/&lt;/gi, "<");
  text = text.replace(/&gt;/gi, ">");
  text = text.replace(/\r/g, "");
  return text;
}

function removeForwardHeaderBlock(text) {
  const lines = text.split(/\r?\n/);
  let startIndex = 0;
  let sawForward = false;
  let endIndex = lines.length;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      if (sawForward) continue;
      startIndex = i + 1;
      continue;
    }

    const lower = trimmed.toLowerCase();
    const isMarker =
      FORWARD_MARKER_RE.test(trimmed) ||
      lower.includes("forwarded message") ||
      lower.startsWith("fwd:") ||
      lower.startsWith("fw:");
    const isHeaderLine =
      FORWARD_REFERENCES.some((field) => lower.startsWith(field)) ||
      lower.startsWith("cc:") ||
      lower.startsWith("bcc:");

    if (isMarker || isHeaderLine) {
      sawForward = true;
      startIndex = i + 1;
      continue;
    }

    if (sawForward) {
      startIndex = i;
      break;
    }

    startIndex = 0;
    break;
  }

  // Trim trailing forward headers too
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const trimmed = lines[i].trim().toLowerCase();
    const isHeaderLine =
      FORWARD_REFERENCES.some((field) => trimmed.startsWith(field)) ||
      trimmed.startsWith("cc:") ||
      trimmed.startsWith("bcc:") ||
      trimmed.startsWith("fwd:") ||
      trimmed.startsWith("fw:");
    if (!trimmed) {
      endIndex = i;
      continue;
    }
    if (isHeaderLine || trimmed.includes("forwarded message") || FORWARD_MARKER_RE.test(trimmed)) {
      endIndex = i;
      continue;
    }
    endIndex = i + 1;
    break;
  }

  if (!sawForward) return text.trim();
  return lines.slice(startIndex, endIndex).join("\n").trim();
}

function collapseWhitespace(text) {
  return text
    .replace(/\n{2,}/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function getPreferredHtml(payload) {
  const { html, text } = extractBodies(payload);
  if (html) return html;
  if (text) return wrapPlainText(text);
  return "";
}

export function extractMeaningfulBody(message) {
  if (!message?.payload) return "";
  const html = getPreferredHtml(message.payload);
  if (!html) return "";
  const converted = convertHtmlToText(html);
  const stripped = removeForwardHeaderBlock(converted);
  const collapsed = collapseWhitespace(stripped);
  return collapsed;
}

function cleanNoiseEdges(text) {
  if (!text) return "";
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const isNoise = (line) => {
    if (!line) return true;
    const lower = line.toLowerCase();
    if (
      lower.startsWith("from:") ||
      lower.startsWith("to:") ||
      lower.startsWith("date:") ||
      lower.startsWith("subject:") ||
      lower.startsWith("reply-to:") ||
      lower.includes("forwarded message") ||
      lower.includes("original message") ||
      /^on .*wrote:$/i.test(line) ||
      lower.startsWith("cc:") ||
      lower.startsWith("bcc:")
    ) {
      return true;
    }
    if (
      lower.includes("sent from my iphone") ||
      lower.includes("sent from my ipad") ||
      lower.includes("unsubscribe") ||
      lower.includes("view this email in your browser")
    ) {
      return true;
    }
    if (lower.startsWith(">")) return true; // quoted reply line
    return false;
  };

  let start = 0;
  let end = lines.length;

  while (start < end && isNoise(lines[start])) start += 1;
  while (end > start && isNoise(lines[end - 1])) end -= 1;

  const middle = lines.slice(start, end).filter((l) => !isNoise(l));
  return middle.join("\n").trim();
}

function hasHeaderMarkers(text) {
  if (!text) return false;
  const lower = text.toLowerCase();
  if (lower.includes("forwarded message") || lower.includes("original message")) return true;
  const lines = text.split(/\r?\n/);
  return lines.some((line) => {
    const l = (line || "").trim().toLowerCase();
    return (
      l.startsWith("from:") ||
      l.startsWith("to:") ||
      l.startsWith("date:") ||
      l.startsWith("subject:") ||
      l.startsWith("cc:") ||
      l.startsWith("bcc:") ||
      l.startsWith("reply-to:") ||
      l.startsWith("fwd:") ||
      l.startsWith("fw:")
    );
  });
}

export function isLowSignalForward(subject, meaningfulText) {
  const body = (meaningfulText || "").trim();
  const cleaned = cleanNoiseEdges(body);
  const words = cleaned ? cleaned.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const charCount = cleaned.length;

  const headerPresent = hasHeaderMarkers(body);

  if (!wordCount) {
    return { skip: true, reason: "Empty content" };
  }

  // Only mark bad when header markers are present AND the remainder is very short.
  if (wordCount <= 3 && charCount < 20 && FYI_TRIGGER_RE.test(cleaned)) {
    return { skip: true, reason: "FYI-only content" };
  }

  if (headerPresent && wordCount < 12 && charCount < 80) {
    if (FYI_TRIGGER_RE.test(cleaned) || wordCount < 6) {
      return { skip: true, reason: "Header with FYI-only content" };
    }
    return { skip: true, reason: "Header with short content" };
  }

  return { skip: false, reason: null };
}

function classifyQuality(subject, meaningfulText) {
  const meta = isLowSignalForward(subject, meaningfulText);
  return meta.skip ? { quality: "bad", reason: meta.reason } : { quality: "good", reason: null };
}

export function buildItemsFromMessage(message) {
  const headers = message.payload?.headers || [];
  const subject = pickHeader(headers, "subject") || "(no subject)";
  const from = pickHeader(headers, "from") || "";
  const date = pickHeader(headers, "date") || "";
  const meaningfulText = extractMeaningfulBody(message);
  const qualityMeta = classifyQuality(subject, meaningfulText);
  const attachments = collectPdfAttachments(message.payload);

  const items = [];
  items.push({
    itemId: `body:${message.id}`,
    messageId: message.id,
    type: "body",
    subject,
    from,
    date,
    quality: qualityMeta.quality,
    qualityReason: qualityMeta.reason,
    meaningfulText,
    filename: `${safeFilename(subject, "email")}-${message.id}.pdf`,
  });

  for (const att of attachments) {
    items.push({
      itemId: `att:${message.id}:${att.attachmentId}`,
      messageId: message.id,
      type: "attachment",
      attachmentId: att.attachmentId,
      subject,
      from,
      date,
      quality: "good",
      qualityReason: null,
      filename: att.filename || `${message.id}.pdf`,
    });
  }

  return items;
}

export async function listRecentEmails(limit = 20) {
  const gmail = await getGmailClient();
  const { data } = await gmail.users.messages.list({
    userId: "me",
    labelIds: ["INBOX"],
    maxResults: limit,
  });

  const messages = data.messages || [];
  const seen = new Set();
  const details = await Promise.all(
    messages.map(async (message) => {
      if (!message.id || seen.has(message.id)) return [];
      seen.add(message.id);
      const meta = await gmail.users.messages.get({
        userId: "me",
        id: message.id,
        format: "full",
      });
      return buildItemsFromMessage({ ...meta.data, id: message.id });
    })
  );

  return details.flat().filter(Boolean);
}

export async function fetchEmailHtml(messageId) {
  const gmail = await getGmailClient();
  const { data } = await gmail.users.messages.get({
    userId: "me",
    id: messageId,
    format: "full",
  });

  const headers = data.payload?.headers || [];
  const subject = pickHeader(headers, "subject") || "(no subject)";
  const from = pickHeader(headers, "from") || "";
  const date = pickHeader(headers, "date") || "";

  const html = getPreferredHtml(data.payload);
  if (!html) {
    throw new Error("Email has no readable body content.");
  }
  const meaningfulText = extractMeaningfulBody(data);
  const qualityMeta = classifyQuality(subject, meaningfulText);

  return {
    id: messageId,
    subject,
    from,
    date,
    html,
    meaningfulText,
    qualityMeta,
    filename: `${safeFilename(subject, "email")}-${messageId}.pdf`,
  };
}

export async function fetchAttachmentBuffer(messageId, attachmentId) {
  const gmail = await getGmailClient();
  const { data } = await gmail.users.messages.attachments.get({
    userId: "me",
    messageId,
    id: attachmentId,
  });
  const buffer = decodeBase64Url(data.data || "");
  if (!buffer) {
    throw new Error("Attachment data missing or invalid");
  }
  return buffer;
}
