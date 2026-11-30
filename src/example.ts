import fs from "fs";
import path from "path";
import {
  rootServer,
  MessageType,
  ChannelMessageEvent,
  ChannelMessageCreatedEvent,
  ChannelMessageCreateRequest,
  RootApiException,
} from "@rootsdk/server-bot";

const STATE_FILE = path.join(process.cwd(), "charon_state.json");
const STEAM_RSS = ["https:/", "store.steampowered" + ".com", "feeds", "news", "app", "1973530", ""].join("/");
const YT_RSS = ["https:/", "www.youtube" + ".com", "feeds", "videos.xml?channel_id=UCpqyr6h4RCXCEswHlkSjykA"].join("/");
const WIKI_API = ["https:/", "limbuscompany.wiki" + ".gg", "api.php"].join("/");
const WIKI_BASE = ["https:/", "limbuscompany.wiki" + ".gg", "wiki", ""].join("/");

interface BotState {
  channelId?: string;
  lastSteamLink?: string;
  lastYtId?: string;
  totalPulls?: number;
}

const PRESCRIPTS = [
  "Before the next hour ends, drink a full glass of water while standing on one foot.",
  "Send a single period to the third person in your recent messages, then say nothing else for ten minutes.",
  "Flip a coin three times. If tails appears twice, hum a lullaby before opening your next door.",
  "Write the name of a Sinner backwards on a scrap of paper and fold it twice.",
  "Do not speak the letter 'E' in your next three sentences.",
  "Count the lightbulbs in the room you are sitting in. Multiply that number by seven.",
  "Compliment the next stranger or friend you speak to, using exactly six words.",
  "Turn around clockwise once before taking your next step.",
];

const SINNERS = [
  "Yi Sang", "Faust", "Don Quixote", "Ryoshu", "Meursault", "Hong Lu",
  "Heathcliff", "Ishmael", "Rodion", "Sinclair", "Outis", "Gregor",
];

function loadState(): BotState {
  try {
    if (fs.existsSync(STATE_FILE)) {
      return JSON.parse(fs.readFileSync(STATE_FILE, "utf-8"));
    }
  } catch (e) {
    console.error("Load state error:", e);
  }
  return {};
}

function saveState(state: BotState): void {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  } catch (e) {
    console.error("Save state error:", e);
  }
}

async function sendToChannel(channelId: string, content: string): Promise<void> {
  const req: ChannelMessageCreateRequest = {
    channelId: channelId as any,
    content,
  };
  try {
    await rootServer.community.channelMessages.create(req);
  } catch (xcpt: unknown) {
    if (xcpt instanceof RootApiException) {
      console.error("RootApiException:", xcpt.errorCode);
    } else {
      console.error("Send error:", xcpt);
    }
  }
}

function decodeXml(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

async function fetchLatestSteam() {
  const res = await fetch(STEAM_RSS, { headers: { "User-Agent": "Mozilla/5.0" } });
  const xml = await res.text();
  const itemMatch = xml.match(/<item>([\s\S]*?)<\/item>/);
  if (!itemMatch) return null;
  const item = Array.from(itemMatch as Iterable<string>).pop() || "";
  const titleMatch = item.match(/<title>([\s\S]*?)<\/title>/);
  const linkMatch = item.match(/<link>([\s\S]*?)<\/link>/);
  if (!titleMatch || !linkMatch) return null;
  return {
    title: decodeXml(Array.from(titleMatch as Iterable<string>).pop() || ""),
    url: decodeXml(Array.from(linkMatch as Iterable<string>).pop() || ""),
  };
}

async function fetchLatestYouTube() {
  const res = await fetch(YT_RSS, { headers: { "User-Agent": "Mozilla/5.0" } });
  const xml = await res.text();
  const entryMatch = xml.match(/<entry>([\s\S]*?)<\/entry>/);
  if (!entryMatch) return null;
  const entry = Array.from(entryMatch as Iterable<string>).pop() || "";
  const idMatch = entry.match(/<yt:videoId>(.*?)<\/yt:videoId>/);
  const titleMatch = entry.match(/<title>([\s\S]*?)<\/title>/);
  if (!idMatch || !titleMatch) return null;
  const vidId = (Array.from(idMatch as Iterable<string>).pop() || "").trim();
  return {
    id: vidId,
    title: decodeXml(Array.from(titleMatch as Iterable<string>).pop() || ""),
    url: ["https:/", "www.youtube" + ".com", "watch?v=" + vidId].join("/"),
  };
}

async function searchWiki(query: string): Promise<string> {
  const url = `${WIKI_API}?action=opensearch&search=${encodeURIComponent(query)}&limit=1&namespace=0&format=json`;
  const res = await fetch(url, { headers: { "User-Agent": "CharonRootBot/1.0" } });
  const data = await res.json();
  const titles = Array.isArray(data) ? data.at(1) : null;
  const firstTitle = Array.isArray(titles) ? titles.at(0) : null;
  if (!firstTitle) {
    return `🚌 Charon looked around the bus, but couldn't find **"${query}"** on the Limbus Company Wiki.`;
  }
  const pageUrl = WIKI_BASE + encodeURIComponent(String(firstTitle).replace(/ /g, "_"));
  const sumUrl = `${WIKI_API}?action=query&prop=extracts&exintro=1&explaintext=1&exsentences=3&titles=${encodeURIComponent(String(firstTitle))}&format=json`;
  const sumRes = await fetch(sumUrl, { headers: { "User-Agent": "CharonRootBot/1.0" } });
  const sumData = await sumRes.json();
  const pages = sumData?.query?.pages || {};
  const pageObj: any = Object.values(pages).at(0);
  const extract = pageObj?.extract ? `\n> ${String(pageObj.extract).trim()}` : "";
  return `📖 **[Limbus Company Wiki — ${firstTitle}]**${extract}\n${pageUrl}`;
}

function runExtraction(): string {
  const lines: string[] = [];
  let gotHigh = false;
  for (let i = 0; i < 10; i++) {
    const roll = Math.random() * 100;
    const sinner = SINNERS.at(Math.floor(Math.random() * SINNERS.length)) || "Yi Sang";
    if (roll < 1.3) {
      gotHigh = true;
      lines.push(`🌈 **[E.G.O]** ${sinner}`);
    } else if (roll < 4.2) {
      gotHigh = true;
      lines.push(`🟡 **[000]** ${sinner}`);
    } else if (roll < 17.0 || (i === 9 && !gotHigh)) {
      lines.push(`🔴 **[00]** ${sinner}`);
    } else {
      lines.push(`⚪ [0] ${sinner}`);
    }
  }
  return lines.join("\n");
}

async function checkFeeds(forcePost = false, overrideChannelId?: string): Promise<void> {
  const state = loadState();
  const targetChannel = overrideChannelId || state.channelId;
  if (!targetChannel) return;

  try {
    const steam = await fetchLatestSteam();
    if (steam && (forcePost || steam.url !== state.lastSteamLink)) {
      state.lastSteamLink = steam.url;
      saveState(state);
      await sendToChannel(
        targetChannel,
        `🚌 **[Limbus Company — Steam Notice]**\n**${steam.title}**\n${steam.url}`
      );
    }
  } catch (err) {
    console.error("Steam check failed:", err);
  }

  try {
    const yt = await fetchLatestYouTube();
    if (yt && (forcePost || yt.id !== state.lastYtId)) {
      state.lastYtId = yt.id;
      saveState(state);
      await sendToChannel(
        targetChannel,
        `🎬 **[ProjectMoon Official — YouTube]**\n**${yt.title}**\n${yt.url}`
      );
    }
  } catch (err) {
    console.error("YouTube check failed:", err);
  }
}

export function initializeExample(): void {
  rootServer.community.channelMessages.on(
    ChannelMessageEvent.ChannelMessageCreated,
    onMessage
  );

  setInterval(() => {
    checkFeeds(false);
  }, 3 * 60 * 1000);
}

async function onMessage(evt: ChannelMessageCreatedEvent): Promise<void> {
  if (evt.messageType === MessageType.System) return;
  const text = evt.messageContent?.trim();
  if (!text) return;

  if (text === "/help") {
    await sendToChannel(
      evt.channelId,
      [
        "🚌 **Charon — Mephistopheles Dispatch & Archive**",
        "• `/setnews` — Bind this channel for automatic Limbus Company & ProjectMoon updates.",
        "• `/latest` — Fetch the newest Steam Notice & ProjectMoon YouTube upload right now.",
        "• `/wiki <name>` — Look up any Sinner, Identity, E.G.O, or Abnormality on wiki.gg.",
        "• `/pull` — Simulate a 10x Limbus Company Extraction (1,300 Lunacy).",
        "• `/prescript` — Receive a randomized Index Prescript.",
      ].join("\n")
    );
  } else if (text === "/setnews") {
    const state = loadState();
    state.channelId = evt.channelId;
    saveState(state);
    await sendToChannel(
      evt.channelId,
      "🚌 *Vroom-vroom.* Charon will drop all ProjectMoon & Limbus Company updates in this channel."
    );
    await checkFeeds(true, evt.channelId);
  } else if (text === "/latest") {
    await checkFeeds(true, evt.channelId);
  } else if (text.startsWith("/wiki ")) {
    const query = text.slice(6).trim();
    if (!query) {
      await sendToChannel(evt.channelId, "🚌 Tell Charon what to look up. Example: `/wiki Wild Hunt Heathcliff`");
      return;
    }
    try {
      const reply = await searchWiki(query);
      await sendToChannel(evt.channelId, reply);
    } catch (e) {
      await sendToChannel(evt.channelId, "🚌 The bus hit a bump—couldn't reach the wiki right now.");
    }
  } else if (text === "/pull") {
    const state = loadState();
    state.totalPulls = (state.totalPulls || 0) + 10;
    saveState(state);
    const results = runExtraction();
    await sendToChannel(
      evt.channelId,
      `🎰 **[10x Extraction — ${state.totalPulls * 130} Total Lunacy Spent]**\n${results}`
    );
  } else if (text === "/prescript") {
    const pick = PRESCRIPTS.at(Math.floor(Math.random() * PRESCRIPTS.length)) || PRESCRIPTS.at(0);
    await sendToChannel(evt.channelId, `📜 **[Index Prescript]**\n*${pick}*`);
  }
}
