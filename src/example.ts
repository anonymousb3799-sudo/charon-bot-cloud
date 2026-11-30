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

interface BotState {
  channelId?: string;
  lastSteamLink?: string;
  lastYtId?: string;
}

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
  return {
    id: (Array.from(idMatch as Iterable<string>).pop() || "").trim(),
    title: decodeXml(Array.from(titleMatch as Iterable<string>).pop() || ""),
    url: ["https:/", "www.youtube" + ".com", "watch?v=" + (Array.from(idMatch as Iterable<string>).pop() || "").trim()].join("/"),
  };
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

  if (text === "/setnews") {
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
  }
}
