# 作业小管家

一个用自然语言帮家长记录孩子作业的 AI Agent 示例：模型负责理解人话，工具负责读写数据，Agent 负责把两者串起来。

前端 React 19 + Vite，后端 Bun + Hono + 内置 SQLite（`bun:sqlite`），数据全部落在服务端。

## 环境要求

## 快速开始（开发模式）

> 要求 [Bun](https://bun.sh) **≥ 1.2**（后端用到内置 `bun:sqlite` 与 Bun 原生 TS 运行）。可用 `bun -v` 检查版本。

需要两个终端分别跑后端和前端：

```bash
# 1. 安装依赖（后端在工作区根目录的 server/ 仓，前端在本目录）
(cd ../server && bun install)
npm install

# 2. 终端 A：启动后端 API 服务（默认端口 3001，--watch 热重启）
npm run server

# 3. 终端 B：启动前端 dev server（端口 5173，/api 自动代理到 3001）
npm run dev
```

然后访问 <http://localhost:5173>。

开箱即用，无需任何 Key：未配置模型时会自动降级为前端规则模拟，功能与交互完全一致。

## 生产模式（单进程）

后端会托管 `dist` 构建产物，一个进程同时服务页面与 API：

```bash
(cd ../server && bun install)
npm install
npm run build
npm start        # http://localhost:3001
```

## 命令一览

| 命令                | 作用                                                |
| ----------------- | ------------------------------------------------- |
| `npm run dev`     | Vite dev server（5173），`/api` 代理到 `localhost:3001` |
| `npm run server`  | 启动 Hono 后端（3001），文件改动自动重启                        |
| `npm start`       | 启动 Hono 后端（生产模式，托管 `dist`）                       |
| `npm run build`   | `tsc -b` 类型检查 + Vite 构建到 `dist/`（含主页面与 admin 入口）  |
| `npm run preview` | 本地预览构建产物                                          |
| `npm run lint`    | oxlint 代码检查                                       |

可选环境变量：`PORT`（后端端口，默认 3001）、`SQLITE_FILE`（数据库文件路径，默认 `../server/data/homework.db`）。

## 切换到真实模型

支持任意 OpenAI 兼容服务，两种配置方式（优先级：**数据库配置 > 环境变量 > 默认值**）：

**方式一：`.env`** **文件**

```bash
cp .env.example .env
```

编辑 `.env` 后重启后端：

```bash
OPENAI_API_KEY=sk-xxx
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
```

**方式二：家长端在线配置**

登录 `/admin`（管理员账号）直接修改，写入 SQLite 后即时生效，无需重启。

Key 只存在于服务端进程，不会进入浏览器产物；调用失败会自动降级为本地模拟并在回复中说明原因。页面右上角徽章会显示「真实模型 · 模型名」。

## 账号（生产加固后）

无内置演示账号。首次使用先用受控 CLI 引导家长账号：

```bash
(cd ../server && bun cli.ts bootstrap <用户名> '<口令（≥8 位，含字母和数字）>')
```

家长登录家长端（`/admin.html`）后：创建孩子与作业本 → 在「账号与授权」里为孩子创建登录账号并授权作业本。
孩子只能登录孩子端（`/`）并只看到被授权的作业本。模型上游地址由服务端环境 `LLM_BASE_URL` 固定，
管理端只能维护 API Key 与模型名。

## 架构

```
浏览器
  App.tsx                 状态编排：选中日期、消息列表
  ├─ ChatPanel.tsx        对话 + 工具调用轨迹
  └─ HomeworkBoard.tsx    当日作业看板（手动按钮复用同一套工具）
  admin/                  家长端：登录、模型配置、作业管理
  lib/
    agent.ts              Agent 循环：调模型 → 执行工具 → 回填结果 → 再调模型
    tools.ts              5 个工具的定义（给模型）与实现（调用后端 API）
    mockAgent.ts          无 Key 时的本地规则引擎，模拟一次 tool calling
    llm.ts                调用 /api/llm/chat，不带任何密钥
    store.ts              后端数据缓存 + useSyncExternalStore
Bun（Hono，端口 3001，代码在工作区根目录的 `server/` 仓）
  server/index.ts         入口：CORS、路由、托管 dist
  server/auth.ts          会话认证（Cookie + 内存 session）
  server/llm.ts           /api/llm/*：模型代理与配置管理
  server/homework.ts      /api/homework/*：作业 CRUD
  server/mistake.ts       /api/mistakes/*：错题本
  server/config.ts        模型配置读取/保存（数据库 > 环境变量 > 默认）
  server/store.ts         SQLite（bun:sqlite）数据源
  server/API.md           全部接口的行为文档
```

### Agent 的工具集

| 工具                  | 作用                              |
| ------------------- | ------------------------------- |
| `list_homework`     | 查询某天已记录的作业                      |
| `add_homework`      | 新增作业（自动查重）                      |
| `update_homework`   | 改状态 / 用时 / 备注，支持按 id、学科、标题关键词匹配 |
| `delete_homework`   | 删除记录错误的作业                       |
| `get_daily_summary` | 统计完成率、累计用时、剩余清单                 |

## 主要 API

| 端点                                                     | 说明                         |
| ------------------------------------------------------ | -------------------------- |
| `GET /api/health`                                      | 健康检查（含当前模型名）               |
| `POST /api/auth/login` / `logout` / `GET /api/auth/me` | 登录会话                       |
| `GET /api/llm/status`                                  | 模型是否已配置                    |
| `GET` / `PUT /api/llm/config`                          | 查看模型配置（Key 脱敏）/ 更新配置（仅管理员） |
| `POST /api/llm/chat`                                   | 模型对话代理（服务端注入 Key 与模型名）     |
| `/api/homework/*`                                      | 作业 CRUD                    |

<br />

## 数据

全部存在后端 SQLite（默认 `../server/data/homework.db`，可用环境变量 `SQLITE_FILE` 覆盖），刷新、重启都不丢；看板底部可以「恢复示例数据」或「清空全部」。

