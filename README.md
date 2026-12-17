# SightWord · 无中文图文音标直连背词 PWA

一款零成本、手机离线优先、电脑端更新可双向同步的「墨墨风 × 严格无中文 × 图文音标直连」背词 PWA。

## 核心特性
- **严格无中文词卡**：内置 5,036 个四六级（CET-4 83.5% / CET-6 69.8%）纯英文图文音标词条（CJK 字符数 = 0），搭配词内点查（Tap-to-Lookup）与标记换图闭环。
- **防剧透双模态 + 墨墨手感**：新词建联微循环（4–6 张回测）+ 复习交替「看词想图」与「纯图盲测（隐藏拼写/音标、禁止自动播音）」+ 三档反馈（忘记/模糊/认识）+ 顶部一键静音与 3 步 Undo 撤销。
- **防积压每日总量封顶**：`今日目标 = 今日复习 + 今日新学`（复习优先，凌晨 04:00 本地换日，`ts-fsrs` `enable_short_term: false`）。
- **三种刷词方式**：① 智能复习（当前默认，复习优先 + FSRS 调度）；② 词频顺序（新词严格按 COCA/BNC 排名 高频→中频→低频 取，首页可看三档进度，可选「跳过 A1 基础词」开关，默认不跳过；到期复习仍优先，FSRS 照常记录）；③ 母语者词感（按「单词 → 核心词感（意象）→ 本能反应」设计的词感卡模式，六要素全英文展开：核心词感一句话 / 脑中画面＋视觉图示 / 灵魂例句 / 词根·词族 / 高频搭配 / 近义辨析；200 个高频抽象词精编，新词先取精编词感词再按词频接续全库，其余词自动回退到英英释义，到期复习同样用词感卡，FSRS 照常记录）。
- **三题型轮换检测**：新词建联（图文音标）之后，复习检测在「纯图盲测（img2word）→ 看词选义（word2sense，单词→英文释义 4 选 1，同词性干扰项，纯英文无中文）→ 看词想图（word2img）」之间轮换；选错记「忘记」并加入本轮重测（同题型重测，答对才过），选对记「认识」，FSRS 照常调度。
- **零成本跨端双向同步**：支持 GitHub Private Gist（含独立压缩图片文件 `img_<id>.b64`、自动处理 1 MB `truncated`、可选 Cloudflare Pages 同源代理 `/api/gist-proxy`）以及一等离线脱敏 JSON 合并导入导出。

## 本地运行与构建
```bash
npm install
npm run dev
npm test
npm run build
```

## 免费部署到 Cloudflare Pages（推荐，自动启用 `/api/gist-proxy`）
1. 将本项目推送到你的 GitHub 仓库。
2. 登录 Cloudflare Pages → 连接该仓库 → 构建命令 `npm run build` → 输出目录 `dist`。
3. 手机浏览器打开分配的 HTTPS 网址，添加到主屏幕即可离线使用。

## 开源协议与署名（License & Attribution）
- **词条、原创插图与英美发音音频**：改编自 [Word Atlas（词光）](https://github.com/designfuchen/word-atlas)（作者：Word Atlas contributors），依据 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 协议使用；本项目已筛选四六级子集并移除全部中文释义，不代表原作者对本项目背书。
- **四六级词表交集索引**：源自 [KyleBing/english-vocabulary](https://github.com/KyleBing/english-vocabulary)（BSD-3-Clause）。
- **词频排名（COCA `frq` / BNC 字段）**：源自 [ECDICT](https://github.com/skywind3000/ECDICT)（MIT）；构建脚本见 `scripts/build-frequency-bank.mjs`（高频 ≤2000 / 中频 2001–5000 / 低频 >5000 或未收录）。
- **记忆调度引擎**：[ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs)（MIT）。
- **母语者词感卡（200 词精编）**：本项目自编原创（核心词感 / 脑中画面 / 灵魂例句 / 词根词族 / 高频搭配 / 近义辨析，全英文零中文），源数据在 `scripts/sense-cards/part-*.json`，由 `scripts/apply-sense-cards.mjs` 校验（禁止 CJK、必填字段、词库存在性）后注入词库；若重跑 `scripts/build-frequency-bank.mjs` 需再跑一次 `apply-sense-cards.mjs`。
- **词感模式端到端冒烟**：`npm run build` 后 `npx vite preview --port 4173`，再运行 `node scripts/smoke-sense.mjs http://localhost:4173/`（依赖 `playwright-core` 与本机 Edge/Chrome）。
