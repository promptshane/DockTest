import fs from "fs";
import path from "path";
import { buildItemsFromMessage, isLowSignalForward, extractMeaningfulBody } from "../gmail.js";

const fixturePath = path.join(process.cwd(), "tests", "fixtures", "forward_with_pdf.json");
const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf-8"));

// Compute meaningful body for visibility.
const meaningful = extractMeaningfulBody(fixture);
const skipMeta = isLowSignalForward("Fwd: CC", meaningful);
const items = buildItemsFromMessage(fixture);
const attachmentItems = items.filter((i) => i.type === "attachment");
const bodyItems = items.filter((i) => i.type === "body");

console.log("Meaningful text:", JSON.stringify(meaningful));
console.log("Skip meta:", skipMeta);
console.log("Items:", items);

if (attachmentItems.length !== 1) {
  console.error(`Expected 1 attachment item, got ${attachmentItems.length}`);
  process.exit(1);
}

if (bodyItems.length !== 1) {
  console.error(`Expected 1 body item, got ${bodyItems.length}`);
  process.exit(1);
}

if (bodyItems[0].quality !== "bad") {
  console.error("Body item should be marked bad for low-signal content.");
  process.exit(1);
}

if (attachmentItems[0].quality !== "good") {
  console.error("Attachment item should be marked good.");
  process.exit(1);
}

console.log("Attachment item test passed.");
