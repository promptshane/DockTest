const refreshBtn = document.getElementById("refresh-btn");
const statusEl = document.getElementById("status");
const listEl = document.getElementById("email-list");
const template = document.getElementById("email-row-template");

refreshBtn.addEventListener("click", () => {
  loadEmails();
});

document.addEventListener("DOMContentLoaded", () => {
  loadEmails();
});

async function loadEmails() {
  setStatus("Loading inbox...");
  listEl.innerHTML = "";

  try {
    const res = await fetch("/api/emails");
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Failed to load inbox.");

    if (!data.emails.length) {
      setStatus("No recent emails found.");
      return;
    }

    const emailCount = new Set(data.emails.map((e) => e.messageId)).size;
    const pdfCount = data.emails.filter((e) => e.type === "attachment" || e.type === "body").length;
    setStatus(`Loaded ${emailCount} emails, Loaded ${pdfCount} PDFs`);
    data.emails.forEach(renderEmail);
  } catch (err) {
    console.error(err);
    setStatus(`Error: ${err.message}`);
  }
}

function renderEmail(email) {
  const node = template.content.firstElementChild.cloneNode(true);
  node.querySelector(".subject").textContent = email.subject;
  const meta = [email.from, email.date].filter(Boolean).join(" • ");
  node.querySelector(".from-date").textContent = meta;
  const typeLabel = email.type === "attachment" ? `Attachment: ${email.filename}` : "Body";
  node.querySelector(".type-label").textContent = typeLabel;

  const button = node.querySelector(".convert-btn");
  const rowStatus = node.querySelector(".row-status");
  const qualityLabel = email.quality === "bad" ? "Bad (low signal)" : "Good";
  rowStatus.textContent = qualityLabel;
  if (email.quality === "bad") {
    rowStatus.classList.add("bad");
  }
  button.addEventListener("click", () =>
    convertEmail(email, button, rowStatus)
  );

  listEl.appendChild(node);
}

async function convertEmail(email, button, rowStatus) {
  rowStatus.textContent = "Converting...";
  rowStatus.classList.remove("skipped");
  button.disabled = true;

  try {
    const res = await fetch(`/api/convert`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ item: email }),
    });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (parseErr) {
      throw new Error(text || "Server returned non-JSON response");
    }
    if (!data.ok) {
      throw new Error(data.error || "Conversion failed.");
    }

    const blob = base64ToBlob(data.pdfBase64, "application/pdf");
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = data.filename || `${email.subject || "email"}.pdf`;
    link.target = "_blank";
    link.rel = "noopener";
    link.click();
    rowStatus.textContent = data.via === "attachment" ? "✓ Attachment downloaded" : "✓ PDF ready";
  } catch (err) {
    console.error(err);
    rowStatus.textContent = `Error: ${err.message}`;
  } finally {
    button.disabled = false;
  }
}

function base64ToBlob(base64, mimeType) {
  const byteCharacters = atob(base64);
  const byteNumbers = new Array(byteCharacters.length);
  for (let i = 0; i < byteCharacters.length; i += 1) {
    byteNumbers[i] = byteCharacters.charCodeAt(i);
  }
  const byteArray = new Uint8Array(byteNumbers);
  return new Blob([byteArray], { type: mimeType });
}

function setStatus(text) {
  statusEl.textContent = text;
}
