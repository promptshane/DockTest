import { extractMeaningfulBody, isLowSignalForward } from "../gmail.js";

const forwardedSample = `---------- Forwarded message ---------
From: Some Person <foo@example.com>
Date: Mon, 1 Jan 2024 12:00:00 -0500
Subject: CC
To: other@example.com

FYI`;

const encoded = Buffer.from(forwardedSample, "utf-8").toString("base64");
const message = {
  payload: {
    mimeType: "text/plain",
    body: { data: encoded },
  },
};

const meaningful = extractMeaningfulBody(message);
const skipMeta = isLowSignalForward("CC", meaningful);

console.log("Meaningful text:", JSON.stringify(meaningful));
console.log("Word count:", meaningful.split(/\s+/).filter(Boolean).length);
console.log("Low-signal forward detected:", skipMeta.skip ? "yes" : "no");

if (!skipMeta.skip) {
  console.error("Expected the forwarded FYI sample to be classified as low-signal.");
  process.exit(1);
}

console.log("Skip check passed.");
