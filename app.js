/* ============================================================
 * 🐾 猜数字大冒险
 * 玩家 vs 宠物（大模型驱动）轮流猜 1-100 的数字。
 * - 宠物大脑：OpenAI 兼容 chat/completions 接口；未配置时本地二分法兜底
 * - 宠物闲聊：根据局面用 LLM 生成活跃气氛的话
 * - 语音：浏览器内置 speechSynthesis 朗读宠物发言
 * ============================================================ */

/* ---------------- 设置（localStorage 持久化） ---------------- */
const LS_KEY = "guessNumber.settings.v1";
const DEFAULT_SETTINGS = {
  baseUrl: "https://api.deepseek.com/v1",
  modelId: "deepseek-chat",
  apiKey: "",
  temperature: 0.8,
  chatEnabled: true,   // 宠物闲聊开关
  voiceRate: 1.0,
  voicePitch: 1.2,
  voiceVolume: 1.0,
  muted: false,
};

let settings = loadSettings();
function loadSettings() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return Object.assign({}, DEFAULT_SETTINGS, raw ? JSON.parse(raw) : {});
  } catch (e) {
    return Object.assign({}, DEFAULT_SETTINGS);
  }
}
function saveSettingsToDisk() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(settings)); } catch (e) {}
}

/* ---------------- DOM 引用 ---------------- */
const $ = (id) => document.getElementById(id);
const secretDisplay = $("secretDisplay");
const turnBadge = $("turnBadge");
const rangeHint = $("rangeHint");
const petAvatar = $("petAvatar");
const bubbleText = $("bubbleText");
const guessInput = $("guessInput");
const guessBtn = $("guessBtn");
const chipsEl = $("chips");
const logEl = $("log");
const overlay = $("overlay");
const overlayContent = $("overlayContent");
const overlayBtn = $("overlayBtn");

/* ---------------- 游戏状态 ---------------- */
let state = {
  secret: null,        // 谜底（null = 未开始）
  turn: "player",      // 'player' | 'pet'
  history: [],         // [{who,num,result}]
  lo: 1, hi: 100,      // 当前可能范围
  over: false,
};
let busy = false;
const guessedSet = new Set();

/* ---------------- 语音合成 ---------------- */
let zhVoice = null;
function loadVoices() {
  if (!("speechSynthesis" in window)) return;
  const vs = speechSynthesis.getVoices();
  zhVoice = vs.find((v) => v.lang && v.lang.toLowerCase().startsWith("zh")) || null;
}
if ("speechSynthesis" in window) {
  loadVoices();
  speechSynthesis.onvoiceschanged = loadVoices;
}

/** 朗读文本，返回 Promise（结束/出错/超时后 resolve）。muted 时短暂延时。 */
function speak(text) {
  return new Promise((resolve) => {
    if (settings.muted || !("speechSynthesis" in window)) {
      setTimeout(resolve, Math.min(1000, 300 + text.length * 60));
      return;
    }
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      if (zhVoice) u.voice = zhVoice;
      u.lang = "zh-CN";
      u.rate = settings.voiceRate;
      u.pitch = settings.voicePitch;
      u.volume = settings.voiceVolume;
      let done = false;
      const fin = () => { if (!done) { done = true; resolve(); } };
      u.onend = fin;
      u.onerror = fin;
      setTimeout(fin, 8000); // 安全超时，避免卡死流程
      speechSynthesis.speak(u);
    } catch (e) {
      resolve();
    }
  });
}

/* ---------------- LLM 客户端（OpenAI 兼容） ---------------- */
function llmConfigured() {
  return !!(settings.baseUrl && settings.modelId && settings.apiKey);
}

async function askLLM(messages, timeoutMs = 30000) {
  let base = settings.baseUrl.trim().replace(/\/+$/, "");
  const url = base.endsWith("/chat/completions") ? base : base + "/chat/completions";
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify({
        model: settings.modelId,
        messages,
        temperature: settings.temperature,
        max_tokens: 300,
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "";
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- 宠物大脑：猜数字 + 闲聊 ---------------- */
function extractJSON(text) {
  if (!text) return null;
  const s = text.indexOf("{"), e = text.lastIndexOf("}");
  if (s === -1 || e === -1 || e < s) return null;
  try { return JSON.parse(text.slice(s, e + 1)); } catch (err) { return null; }
}

function cleanLine(text, maxLen = 40) {
  if (!text) return "";
  let t = String(text).trim().replace(/^["'“”]+|["'“”]+$/g, "").trim();
  // 去掉模型可能带的 "line:" / 前缀说明
  t = t.replace(/^(宠物|我)?[:：]\s*/, "");
  if (t.length > maxLen) t = t.slice(0, maxLen);
  return t;
}

/** 本地兜底猜测：在 [lo,hi] 未猜过的候选里取中间值（近似二分） */
function fallbackGuess() {
  const cands = [];
  for (let n = state.lo; n <= state.hi; n++) if (!guessedSet.has(n)) cands.push(n);
  if (cands.length === 0) return null;
  return cands[Math.floor((cands.length - 1) / 2)];
}

const CANNED = {
  greeting: ["主人主人，我来啦！", "准备好了吗？开始咯～", "今天手感超好哦！"],
  reactBig: ["哎呀太大了啦～", "往小了猜嘛！", "太高了，高了一大截！", "小一点小一点～"],
  reactSmall: ["太小啦，再大胆点！", "往上猜呀～", "太低咯，飞起来！", "再大一点点～"],
  guess: (n) => [`我猜是 ${n} 哦！`, `${n}？感觉就是它！`, "让我试试 ${n}～", "直觉告诉我 ${n}！"],
  dup: ["这个已经猜过啦，换个数字嘛～", "重复的就不算咯～"],
};
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/** 宠物出招：返回 {num, line}。优先 LLM，失败/未配置则兜底。 */
async function petGetGuess() {
  if (!llmConfigured()) {
    const num = fallbackGuess();
    return { num, line: pick(CANNED.guess(num)) };
  }
  const histDesc = state.history.map((h) => `${h.num}(${h.result === "big" ? "大了" : h.result === "small" ? "小了" : "猜中"})`).join("、");
  const sys = `你是一只可爱的宠物，正在和主人玩猜数字游戏（1-100）。
当前已知信息：
- 谜底一定在 [${state.lo}, ${state.hi}] 之间
- 历史猜测与结果：${histDesc || "无"}
请从剩余可能中选择一个最聪明的猜测。只输出一个 JSON 对象，不要任何其他文字，格式严格为：{"guess": <整数>, "line": "<你猜这个数字时说的俏皮话，不超过15字>"}`;
  try {
    const content = await askLLM([{ role: "system", content: sys }]);
    const parsed = extractJSON(content);
    if (parsed && Number.isInteger(parsed.guess) &&
        parsed.guess >= state.lo && parsed.guess <= state.hi &&
        !guessedSet.has(parsed.guess)) {
      return { num: parsed.guess, line: cleanLine(parsed.line) || pick(CANNED.guess(parsed.guess)) };
    }
    // 模型给的数字不合法 → 用兜底数字，但尽量保留模型的俏皮话
    const num = fallbackGuess();
    return { num, line: (parsed && cleanLine(parsed.line)) || pick(CANNED.guess(num)) };
  } catch (e) {
    const num = fallbackGuess();
    return { num, line: pick(CANNED.guess(num)) };
  }
}

/** 宠物开场白：游戏开始时用 LLM 打气（未配置则兜底）。 */
async function petGreeting() {
  if (!llmConfigured()) return pick(CANNED.greeting);
  try {
    const c = await askLLM([{ role: "system", content: "你是主人的宠物，猜数字游戏（1-100）开始了！请用一句可爱的话给主人打气开场（不超过15字）。只输出这句话本身。" }]);
    return cleanLine(c) || pick(CANNED.greeting);
  } catch (e) {
    return pick(CANNED.greeting);
  }
}

/** 宠物闲聊：对主人上一步的猜测做情境回应。返回一句话（可能为空=跳过）。 */
async function petReact(playerNum, result) {
  if (!settings.chatEnabled) return "";
  const fb = result === "big" ? "大了" : "小了";
  if (!llmConfigured()) {
    return pick(result === "big" ? CANNED.reactBig : CANNED.reactSmall);
  }
  const sys = `你是主人的宠物，正在陪主人玩猜数字游戏（1-100）。主人刚猜了 ${playerNum}，结果是：${fb}。
请用一句简短、可爱、活跃气氛的话回应（不超过20字），可以调侃或鼓励。只输出这句话本身，不要引号、不要 JSON。`;
  try {
    const c = await askLLM([{ role: "system", content: sys }]);
    return cleanLine(c) || pick(result === "big" ? CANNED.reactBig : CANNED.reactSmall);
  } catch (e) {
    return pick(result === "big" ? CANNED.reactBig : CANNED.reactSmall);
  }
}

/* ---------------- UI 渲染 ---------------- */
function showBubble(text, mode) {
  bubbleText.textContent = text;
  petAvatar.className = "pet-avatar " + (mode || "idle");
}

function updateInputState() {
  const canGuess = state.secret !== null && !state.over && state.turn === "player" && !busy;
  guessInput.disabled = !canGuess;
  guessBtn.disabled = !canGuess;
}

function renderTurn() {
  if (state.over) return;
  turnBadge.textContent = state.turn === "player" ? "🎮 轮到你了" : "🐱 宠物思考中…";
  turnBadge.className = "turn-badge " + (state.turn === "player" ? "you" : "pet");
  updateInputState();
}

function updateRange() {
  rangeHint.textContent = `当前范围：${Math.max(1, state.lo)} - ${Math.min(100, state.hi)}`;
}

function appendLog(who, num, result) {
  const div = document.createElement("div");
  div.className = "log-entry " + who;
  const fb = result === "hit" ? "猜中了 🎉" : result === "big" ? "大了 ⬆️" : "小了 ⬇️";
  div.innerHTML = `<span class="who">${who === "player" ? "你" : "宠物🐱"}</span> 猜了 <b>${num}</b> → ${fb}`;
  logEl.appendChild(div);
  logEl.scrollTop = logEl.scrollHeight;
}

function addChip(num, result) {
  const c = document.createElement("span");
  c.className = "chip " + (result === "hit" ? "hit" : result === "big" ? "big" : "small");
  c.textContent = num + (result === "hit" ? "✓" : result === "big" ? "▲" : "▼");
  chipsEl.appendChild(c);
}

/** 记录一次猜测：更新范围/历史，写日志与 chip，返回结果 */
function registerGuess(who, num) {
  let result;
  if (num === state.secret) result = "hit";
  else if (num > state.secret) { result = "big"; state.hi = Math.min(state.hi, num - 1); }
  else { result = "small"; state.lo = Math.max(state.lo, num + 1); }
  guessedSet.add(num);
  state.history.push({ who, num, result });
  appendLog(who, num, result);
  addChip(num, result);
  updateRange();
  return result;
}

/* ---------------- 游戏流程 ---------------- */
async function newGame() {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  state = { secret: Math.floor(Math.random() * 100) + 1, turn: "player", history: [], lo: 1, hi: 100, over: false };
  guessedSet.clear();
  busy = false;
  secretDisplay.textContent = "???";
  secretDisplay.classList.remove("revealed");
  chipsEl.innerHTML = "";
  logEl.innerHTML = "";
  overlay.classList.add("hidden");
  updateRange();
  renderTurn();

  // 宠物开场白（LLM 或兜底）
  showBubble("…", "thinking");
  const greet = await petGreeting();
  if (state.over) return; // 期间被重置/结束则忽略
  showBubble(greet, "talking");
  speak(greet);
}

function endGame(winner) {
  state.over = true;
  busy = false;
  updateInputState();
  secretDisplay.textContent = String(state.secret);
  secretDisplay.classList.add("revealed");
  const winText = winner === "player" ? "🎉 你赢了！太厉害了！" : "🐱 宠物猜中了…下次加油！";
  overlayContent.innerHTML = `<h2>${winText}</h2><p>谜底数字是 <b style="font-size:26px;color:#f59e0b">${state.secret}</b></p>`;
  overlayBtn.textContent = "🔄 再来一局";
  overlay.classList.remove("hidden");
  speak(winner === "player" ? "恭喜你，你赢啦！" : "哎呀，被宠物猜中了呢。");
}

/** 玩家猜测入口 */
async function handleGuess() {
  if (state.secret === null || state.over || state.turn !== "player" || busy) return;
  const raw = guessInput.value.trim();
  const num = Number(raw);
  if (!raw || !Number.isInteger(num) || num < 1 || num > 100) {
    showBubble("请输入 1-100 的整数哦～", "talking");
    return;
  }
  if (guessedSet.has(num)) {
    const line = pick(CANNED.dup);
    showBubble(line, "talking");
    speak(line);
    return;
  }

  guessInput.value = "";
  const result = registerGuess("player", num);
  if (result === "hit") { endGame("player"); return; }

  // 进入宠物阶段：闲聊 + 出招
  busy = true;
  state.turn = "pet";
  renderTurn();
  await runPetPhase(num, result);
}

/** 宠物阶段：先对主人的猜测做情境闲聊，然后自己猜 */
async function runPetPhase(playerNum, playerResult) {
  // 1) 闲聊（活跃气氛）
  const react = await petReact(playerNum, playerResult);
  if (react) {
    showBubble(react, "talking");
    await speak(react);
  }

  // 2) 宠物出招
  showBubble("思考中…", "thinking");
  await sleep(600);
  const { num, line } = await petGetGuess();
  if (num === null) return; // 理论上不会发生（未猜完前必有候选）

  const result = registerGuess("pet", num);
  const say = line || `我猜是 ${num}！`;
  showBubble(say, "talking");
  await speak(say);

  if (result === "hit") { endGame("pet"); return; }

  // 回到玩家回合
  state.turn = "player";
  busy = false;
  renderTurn();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- 遮罩（开始 / 结束） ---------------- */
function showStartOverlay() {
  overlayContent.innerHTML = `<h2>🐾 猜数字大冒险</h2><p>系统已想好一个 <b>1-100</b> 的数字。<br>你和宠物轮流猜，谁先猜中谁就赢～<br><span style="font-size:13px;opacity:.7">（宠物的发言会用浏览器语音朗读）</span></p>`;
  overlayBtn.textContent = "🎮 开始游戏";
  overlay.classList.remove("hidden");
}

/* ---------------- 设置弹窗 ---------------- */
const settingsModal = $("settingsModal");
function openSettings() {
  $("setBaseUrl").value = settings.baseUrl;
  $("setModelId").value = settings.modelId;
  $("setApiKey").value = settings.apiKey;
  $("setTemp").value = settings.temperature;
  $("tempVal").textContent = Number(settings.temperature).toFixed(1);
  $("setChat").checked = !!settings.chatEnabled;
  $("setRate").value = settings.voiceRate;
  $("rateVal").textContent = Number(settings.voiceRate).toFixed(1);
  $("setPitch").value = settings.voicePitch;
  $("pitchVal").textContent = Number(settings.voicePitch).toFixed(1);
  $("setVol").value = settings.voiceVolume;
  $("volVal").textContent = Number(settings.voiceVolume).toFixed(1);
  $("testStatus").textContent = "";
  settingsModal.classList.remove("hidden");
}

function readSettingsForm() {
  settings.baseUrl = $("setBaseUrl").value.trim();
  settings.modelId = $("setModelId").value.trim();
  settings.apiKey = $("setApiKey").value.trim();
  settings.temperature = Number($("setTemp").value);
  settings.chatEnabled = $("setChat").checked;
  settings.voiceRate = Number($("setRate").value);
  settings.voicePitch = Number($("setPitch").value);
  settings.voiceVolume = Number($("setVol").value);
}

async function testConnection() {
  readSettingsForm();
  const st = $("testStatus");
  if (!settings.baseUrl || !settings.modelId) { st.textContent = "⚠️ 请先填写 Base URL 和模型 ID"; return; }
  st.textContent = "⏳ 测试中…";
  try {
    const c = await askLLM([{ role: "system", content: "Reply with OK." }, { role: "user", content: "ping" }], 15000);
    st.textContent = "✅ 连接成功：" + (c || "(空回复)").slice(0, 40);
  } catch (e) {
    st.textContent = "❌ 失败：" + e.message;
  }
}

/* ---------------- 事件绑定 ---------------- */
guessBtn.addEventListener("click", handleGuess);
guessInput.addEventListener("keydown", (e) => { if (e.key === "Enter") handleGuess(); });
overlayBtn.addEventListener("click", newGame);
$("newGameBtn").addEventListener("click", () => { if (state.secret !== null || !overlay.classList.contains("hidden")) newGame(); });
$("settingsBtn").addEventListener("click", openSettings);
$("cancelSettings").addEventListener("click", () => settingsModal.classList.add("hidden"));
$("saveSettings").addEventListener("click", () => {
  readSettingsForm();
  saveSettingsToDisk();
  updateMuteIcon();
  settingsModal.classList.add("hidden");
});
$("testBtn").addEventListener("click", testConnection);

function updateMuteIcon() { $("muteBtn").textContent = settings.muted ? "🔇" : "🔊"; }
$("muteBtn").addEventListener("click", () => {
  settings.muted = !settings.muted;
  if (settings.muted && "speechSynthesis" in window) speechSynthesis.cancel();
  updateMuteIcon();
});

// 滑杆数值实时显示
[["setTemp","tempVal"],["setRate","rateVal"],["setPitch","pitchVal"],["setVol","volVal"]].forEach(([inp, out]) => {
  $(inp).addEventListener("input", () => { $(out).textContent = Number($(inp).value).toFixed(1); });
});

/* ---------------- 初始化 ---------------- */
updateMuteIcon();
showStartOverlay();
