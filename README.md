# 🐾 猜数字大冒险

> 和AI宠物比拼智力，看谁先猜中1~100之间的神秘数字！

🎮 **[在线体验](https://rink1969.github.io/guess-number/)**

---

## ✨ 功能亮点

| 特性 | 说明 |
|------|------|
| 🎮 人机对战 | 你与AI宠物轮流猜测，竞争谁先命中谜底 |
| 🧠 大模型驱动 | 支持接入 OpenAI 兼容接口（如 DeepSeek），让宠物拥有"真正的大脑" |
| 💬 趣味闲聊 | 宠物会根据局面实时吐槽、打气，游戏氛围拉满 |
| 🔊 语音朗读 | 浏览器内置语音合成，宠物开口说话 |
| 🎯 智能兜底 | 未配置大模型时，宠物自动切换为二分法策略，依然很强 |
| ⚙️ 丰富设置 | 模型参数、语音语速/音调/音量、闲聊开关均可调节 |

---

## 🚀 快速开始

### 方式一：直接在线玩

点击上方 **[在线体验](https://rink1969.github.io/guess-number/)** 链接即可开始游戏。

### 方式二：本地运行

```bash
git clone https://github.com/rink1969/guess-number.git
cd guess-number
# 直接用浏览器打开 index.html，或启动任意静态服务器
npx serve .
```

---

## 🎲 游戏规则

1. 系统随机生成一个 **1 到 100** 之间的整数
2. 你和宠物 **轮流猜测**
3. 每次猜测后，系统会提示「大了 ⬆️」或「小了 ⬇️」
4. 根据提示缩小范围，**先猜中者获胜**

---

## 🔌 大模型配置（可选）

游戏开箱即用，无需任何配置。若想解锁宠物的"完全体"，可按以下步骤接入大模型：

1. 点击右上角 **⚙️ 设置**
2. 填写你的 OpenAI 兼容 API 信息：
   - **Base URL**：如 `https://api.deepseek.com/v1`
   - **模型 ID**：如 `deepseek-chat`
   - **API Key**：你的密钥
3. 可选调整 **Temperature**、**闲聊开关**、**语音参数**
4. 点击 **🔌 测试连接** 确认可用
5. 保存设置，开始新游戏

> 💡 所有设置均保存在浏览器本地（`localStorage`），不会上传至任何服务器。

---

## 🛠 技术栈

- **前端**：原生 HTML5 + CSS3 + JavaScript（无框架依赖）
- **AI 接口**：OpenAI 兼容 `chat/completions` API
- **语音**：Web Speech API (`speechSynthesis`)
- **部署**：GitHub Pages + GitHub Actions 自动发布

---

## 📁 项目结构

```
guess-number/
├── index.html          # 游戏页面
├── style.css           # 样式
├── app.js              # 游戏逻辑 & LLM 交互
├── .github/
│   └── workflows/
│       └── pages.yml   # GitHub Pages 自动部署
└── README.md           # 本文件
```

---

## 📄 License

MIT
