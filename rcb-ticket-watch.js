#!/usr/bin/env node

const crypto = require("node:crypto");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);

const DEFAULT_URL = "https://shop.royalchallengers.com/ticket";
const DEFAULT_INTERVAL_SECONDS = Number(process.env.POLL_INTERVAL_SECONDS || 5);

function parseBooleanEnv(value, defaultValue) {
  if (value == null || value === "") {
    return defaultValue;
  }

  const normalized = String(value).trim().toLowerCase();

  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }

  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }

  return defaultValue;
}

function parseArgs(argv) {
  const options = {
    url: process.env.WATCH_URL || DEFAULT_URL,
    intervalSeconds: DEFAULT_INTERVAL_SECONDS,
    desktopAlert: process.platform === "darwin",
    openOnAlert: process.platform === "darwin",
    soundOnAlert: process.platform === "darwin",
    keywords: (process.env.WATCH_KEYWORDS || "")
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || "",
    telegramChatId: process.env.TELEGRAM_CHAT_ID || "",
  };

  options.desktopAlert = parseBooleanEnv(process.env.DESKTOP_ALERT, options.desktopAlert);
  options.openOnAlert = parseBooleanEnv(process.env.OPEN_ON_ALERT, options.openOnAlert);
  options.soundOnAlert = parseBooleanEnv(process.env.SOUND_ON_ALERT, options.soundOnAlert);

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === "--url" && argv[i + 1]) {
      options.url = argv[i + 1];
      i += 1;
      continue;
    }

    if (arg === "--interval" && argv[i + 1]) {
      const parsed = Number(argv[i + 1]);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error("`--interval` must be a positive number of seconds.");
      }
      options.intervalSeconds = parsed;
      i += 1;
      continue;
    }

    if (arg === "--keyword" && argv[i + 1]) {
      options.keywords.push(argv[i + 1].toLowerCase());
      i += 1;
      continue;
    }

    if (arg === "--no-desktop") {
      options.desktopAlert = false;
      continue;
    }

    if (arg === "--telegram-bot-token" && argv[i + 1]) {
      options.telegramBotToken = argv[i + 1];
      i += 1;
      continue;
    }

    if (arg === "--telegram-chat-id" && argv[i + 1]) {
      options.telegramChatId = argv[i + 1];
      i += 1;
      continue;
    }

    if (arg === "--no-open") {
      options.openOnAlert = false;
      continue;
    }

    if (arg === "--no-sound") {
      options.soundOnAlert = false;
      continue;
    }

    if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  return options;
}

function printHelp() {
  console.log(`
Usage:
  node rcb-ticket-watch.js [options]

Options:
  --url <url>           Page to monitor. Defaults to the RCB ticket page.
  --interval <seconds>  Poll interval in seconds. Default: 5
  --keyword <text>      Alert if this text appears in the response body.
                        Repeat this flag to watch multiple keywords.
  --telegram-bot-token  Telegram bot token. Can also use TELEGRAM_BOT_TOKEN.
  --telegram-chat-id    Telegram chat id. Can also use TELEGRAM_CHAT_ID.
  --no-desktop          Do not use macOS desktop notifications.
  --no-open             Do not open the page when an alert fires.
  --no-sound            Do not beep when an alert fires.
  --help, -h            Show this help text.

Examples:
  node rcb-ticket-watch.js
  node rcb-ticket-watch.js --interval 3
  node rcb-ticket-watch.js --telegram-bot-token <token> --telegram-chat-id <chat_id>
  node rcb-ticket-watch.js --no-desktop
  node rcb-ticket-watch.js --keyword "buy now" --keyword "tickets available"
`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sha256(input) {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function buildSignature(snapshot) {
  return JSON.stringify({
    etag: snapshot.etag,
    lastModified: snapshot.lastModified,
    contentLength: snapshot.contentLength,
    bodyHash: snapshot.bodyHash,
  });
}

function summarizeDiff(previous, next) {
  const changes = [];

  if (previous.etag !== next.etag) {
    changes.push(`etag: ${previous.etag || "none"} -> ${next.etag || "none"}`);
  }

  if (previous.lastModified !== next.lastModified) {
    changes.push(
      `last-modified: ${previous.lastModified || "none"} -> ${next.lastModified || "none"}`
    );
  }

  if (previous.contentLength !== next.contentLength) {
    changes.push(
      `content-length: ${previous.contentLength || "none"} -> ${next.contentLength || "none"}`
    );
  }

  if (previous.bodyHash !== next.bodyHash) {
    changes.push("body hash changed");
  }

  return changes.length > 0 ? changes.join(", ") : "response changed";
}

async function fetchSnapshot(url) {
  const response = await fetch(url, {
    headers: {
      "cache-control": "no-cache",
      pragma: "no-cache",
      "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/537.36 (KHTML, like Gecko) Chrome Safari",
    },
    redirect: "follow",
  });

  const body = await response.text();

  return {
    ok: response.ok,
    status: response.status,
    url: response.url,
    etag: response.headers.get("etag"),
    lastModified: response.headers.get("last-modified"),
    contentLength: response.headers.get("content-length"),
    bodyHash: sha256(body),
    bodyLower: body.toLowerCase(),
  };
}

async function notify(title, message, url, { desktopAlert, openOnAlert, soundOnAlert }) {
  if (!desktopAlert || process.platform !== "darwin") {
    return;
  }

  const scripts = [
    `display notification ${toAppleScriptString(message)} with title ${toAppleScriptString(title)}`,
  ];

  if (soundOnAlert) {
    scripts.push("beep 3");
  }

  if (openOnAlert) {
    scripts.push(`do shell script "open ${escapeForDoubleQuotedShell(url)}"`);
  }

  const args = [];
  for (const script of scripts) {
    args.push("-e", script);
  }

  await execFileAsync("osascript", args);
}

async function notifyTelegram(title, message, url, { telegramBotToken, telegramChatId }) {
  if (!telegramBotToken || !telegramChatId) {
    return;
  }

  const text = `${title}\n${message}\n${url}`;
  const endpoint = `https://api.telegram.org/bot${telegramBotToken}/sendMessage`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify({
      chat_id: telegramChatId,
      text,
      disable_web_page_preview: false,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Telegram notification failed: ${response.status} ${errorText}`);
  }
}

function toAppleScriptString(value) {
  return `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function escapeForDoubleQuotedShell(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const seenAlertSignatures = new Set();

  console.log(
    `[watch] Monitoring ${options.url} every ${options.intervalSeconds}s on ${new Date().toLocaleString()}`
  );

  if (options.keywords.length > 0) {
    console.log(`[watch] Keyword mode enabled: ${options.keywords.join(", ")}`);
  }

  if (options.telegramBotToken && options.telegramChatId) {
    console.log("[watch] Telegram mobile alerts enabled");
  } else {
    console.log("[watch] Telegram mobile alerts disabled");
  }

  if (options.desktopAlert && process.platform === "darwin") {
    console.log("[watch] Desktop alerts enabled");
  } else {
    console.log("[watch] Desktop alerts disabled");
  }

  let baseline = await fetchSnapshot(options.url);
  let baselineSignature = buildSignature(baseline);
  let lastHealthySignature = baselineSignature;

  console.log(
    `[watch] Baseline captured: status=${baseline.status}, etag=${baseline.etag || "none"}, last-modified=${
      baseline.lastModified || "none"
    }, content-length=${baseline.contentLength || "none"}`
  );

  while (true) {
    await sleep(options.intervalSeconds * 1000);

    try {
      const next = await fetchSnapshot(options.url);
      const nextSignature = buildSignature(next);

      const matchedKeyword = options.keywords.find((keyword) => next.bodyLower.includes(keyword));
      const publicChangeDetected = nextSignature !== lastHealthySignature;

      if (publicChangeDetected || matchedKeyword) {
        const reason = matchedKeyword
          ? `keyword matched: "${matchedKeyword}"`
          : summarizeDiff(baseline, next);

        if (!seenAlertSignatures.has(nextSignature + reason)) {
          console.log(`[alert] ${new Date().toLocaleTimeString()} ${reason}`);
          await notify("RCB ticket page changed", reason, options.url, options);
          await notifyTelegram("RCB ticket page changed", reason, options.url, options);
          seenAlertSignatures.add(nextSignature + reason);
        }
      } else {
        console.log(
          `[watch] ${new Date().toLocaleTimeString()} no change (status=${next.status}, etag=${next.etag || "none"})`
        );
      }

      if (next.ok) {
        lastHealthySignature = nextSignature;
      }

      baseline = next;
    } catch (error) {
      console.error(
        `[watch] ${new Date().toLocaleTimeString()} fetch failed: ${error.message || String(error)}`
      );
    }
  }
}

main().catch((error) => {
  console.error(`[watch] ${error.message || String(error)}`);
  process.exit(1);
});
